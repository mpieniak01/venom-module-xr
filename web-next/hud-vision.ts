import {
  type VisionObject,
  drawVisionResult,
  startVisionStream,
  VISION_TTL_MS,
  type VisionResult,
} from "@/lib/optional-modules/vision-stream";
import {catalogObject, safePresentation, shortName, semanticObjectName} from "./catalog-presentation";

const messages = {
  pl: {
    pick: "Y · wybierz", target: "Cel",
    pending: "Czekam na analizę", unavailable: "Brak analizy", stale: "Wynik wygasł",
    missing: "Brak obrazu", objects: "Obiekty", moving: "Ruch", unknown: "Ruch nieustalony",
    still: "Nie wykryto ruchu", low_light: "Słabe światło", too_dark: "Za ciemno",
    overexposed: "Prześwietlenie", low_contrast: "Niski kontrast",
  },
  en: {
    pick: "Y · select", target: "Target",
    pending: "Waiting for analysis", unavailable: "Analysis unavailable", stale: "Result expired",
    missing: "No video", objects: "Objects", moving: "Motion", unknown: "Motion uncertain",
    still: "No motion detected", low_light: "Low light", too_dark: "Too dark",
    overexposed: "Overexposed", low_contrast: "Low contrast",
  },
  de: {
    pick: "Y · auswählen", target: "Ziel",
    pending: "Warte auf Analyse", unavailable: "Analyse fehlt", stale: "Ergebnis abgelaufen",
    missing: "Kein Bild", objects: "Objekte", moving: "Bewegung", unknown: "Bewegung unklar",
    still: "Keine Bewegung erkannt", low_light: "Wenig Licht", too_dark: "Zu dunkel",
    overexposed: "Überbelichtet", low_contrast: "Wenig Kontrast",
  },
};

export type VisionHeader = { title: string; detail: string; warning: boolean };

function describe(result: VisionResult, words: typeof messages.pl): VisionHeader {
  if (result.profile === "raw") return { title: "Vision", detail: result.analysis_location === "local" ? "Rider-Pi" : "RGB", warning: false };
  const { objects, quality } = result;
  const light = quality && quality.state !== "ok" ? words[quality.state] : "";
  const moving = objects.filter(o => o.motion === "moving");
  let detail = "";
  if (moving.length) {
    const ids = moving.slice(0, 3).map(o => { const name = catalogObject(o)?.name; return name ? shortName(name) : "#" + o.track_id; }).join(" ");
    const extra = moving.length > 3 ? " +" + (moving.length - 3) : "";
    detail = words.moving + " " + ids + extra;
  } else if (objects.length) {
    detail = objects.every(o => o.motion === "static") ? words.still : words.unknown;
  }
  return {
    title: "Vision · " + words.objects + " " + objects.length,
    detail: [light, detail].filter(Boolean).join(" · "),
    warning: !!light || !!moving.length,
  };
}

// The sampler owns neither camera nor control state. Never await inference in
// the render loop, and retire the whole stream when its picture disappears.
export function hudVision(
  source: "rider" | "loona",
  frame: HTMLCanvasElement | HTMLVideoElement,
  language = "pl",
) {
  const key = language.slice(0, 2);
  const words = messages[key === "de" || key === "en" ? key : "pl"];
  let latest: VisionResult | null = null;
  let summary: VisionHeader | undefined;
  let reason = words.pending;
  let received = false;
  let close: (() => void) | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let failed = false;
  type Cursor = { x: number; y: number };
  let cursor: Cursor | undefined;
  let selected: VisionObject | undefined;
  let held = false;

  function point(at: Cursor | undefined, pressed: boolean, cancel: boolean) {
    const click = pressed && !held;
    held = pressed;
    cursor = cancel ? undefined : at;
    if (cancel || !latest || performance.now() - latest.captured_ms >= VISION_TTL_MS) {
      selected = undefined;
      return;
    }
    if (!click || !at) return;
    const x = at.x * latest.width, y = at.y * latest.height;
    // Prefer a small foreground target over a large enclosing region.
    let best = Infinity;
    let hit: VisionObject | undefined;
    for (const object of latest.objects) {
      const [l, t, r, b] = object.bbox;
      const size = (r - l) * (b - t);
      if (x >= l && x <= r && y >= t && y <= b && size > 0 && size < best) {
        hit = object;
        best = size;
      }
    }
    const id = hit?.track_id;
    selected = id !== selected?.track_id && latest.objects.filter(o => o.track_id === id).length === 1
      ? hit : undefined;
  }

  function stop() {
    clearTimeout(pending);
    pending = undefined;
    close?.();
    close = undefined;
    latest = null;
    cursor = selected = undefined;
    summary = undefined;
    reason = words.pending;
    received = false;
  }

  function begin() {
    pending = undefined;
    try {
      close = startVisionStream({
        source,
        getFrame: () => frame,
        onResult: incoming => {
          const value = safePresentation(incoming, true);
          if (!value || value.session_id !== latest?.session_id) selected = undefined;
          if (value && selected) {
            const id = selected.track_id;
            const hits = value.objects.filter(o => o.track_id === id);
            selected = hits.length === 1 && hits[0].label === selected.label &&
              catalogObject(hits[0])?.id === catalogObject(selected)?.id ? hits[0] : undefined;
          }
          if (value) received = true;
          latest = value;
          summary = value ? describe(value, words) : undefined;
        },
        onError: error => {
          if (!error) return;
          if (error === "unavailable") reason = words.unavailable;
          else if (error === "frame" && !received) reason = words.missing;
          else reason = words.stale;
        },
      });
    } catch {
      failed = true;
    }
  }

  function header(visible: boolean): VisionHeader {
    if (visible && summary && latest && performance.now() - latest.captured_ms < VISION_TTL_MS) {
      if (selected) {
        return {
          ...summary,
          title: words.target + (catalogObject(selected) ? " · " + shortName(catalogObject(selected)!.name)
            : " #" + selected.track_id + " · " + semanticObjectName(selected, language)),
        };
      }
      if (cursor) return { ...summary, title: summary.title + " · " + words.pick };
      return summary;
    }
    let detail = reason;
    if (!visible) detail = words.missing;
    else if (failed) detail = words.unavailable;
    else if (latest) detail = words.stale;
    return { title: "Vision", detail, warning: detail !== words.pending };
  }

  function draw(
    context: CanvasRenderingContext2D,
    area: { x: number; y: number; w: number; h: number },
  ) {
    if (failed) return;
    if (!close && pending === undefined) pending = setTimeout(begin, 0);
    if (!latest) return;
    try {
      drawVisionResult(context, {...latest, objects: latest.objects.map(object => ({...object, label: semanticObjectName(object, language), category_labels: undefined}))}, area.x, area.y, area.w, area.h);
      if (performance.now() - latest.captured_ms >= VISION_TTL_MS) return;
      const target = selected && latest.objects.find(o => o.track_id === selected?.track_id && o.label === selected.label);
      context.save();
      context.beginPath();
      context.rect(area.x, area.y, area.w, area.h);
      context.clip();
      if (target) {
        const [l, t, r, b] = target.bbox;
        const sx = area.w / latest.width, sy = area.h / latest.height;
        context.strokeStyle = "#ff69e6";
        context.lineWidth = 6;
        context.strokeRect(area.x + l * sx, area.y + t * sy, (r - l) * sx, (b - t) * sy);
      }
      if (cursor) {
        context.beginPath();
        context.arc(area.x + cursor.x * area.w, area.y + cursor.y * area.h, 10, 0, Math.PI * 2);
        context.strokeStyle = "#111";
        context.lineWidth = 7;
        context.stroke();
        context.strokeStyle = "#fff";
        context.lineWidth = 3;
        context.stroke();
      }
      context.restore();
    } catch {
      // A broken optional overlay must not interrupt an XR render callback.
      failed = true;
      stop();
    }
  }
  return { draw, stop, header, point };
}
