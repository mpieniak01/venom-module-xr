import type { VisionObject, VisionResult } from "@/lib/optional-modules/vision-stream";

// Simulated percentages only. Positive turn is clockwise.
const stop = Object.freeze({ speedPct: 0, turnPct: 0 });

// Monocular target size is an image-space setpoint, not obstacle clearance.
export function simulateFollow(
  frame: VisionResult | null,
  selected: Pick<VisionObject, "label" | "track_id">,
  now: number,
) {
  if (!frame) return stop;
  const { width, height, quality } = frame;
  const age = now - frame.captured_ms;
  if (!(age >= 0 && age < 500) || !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
      (quality && (quality.state !== "ok" && quality.state !== "low_light")) ||
      (quality && quality.luma_median <= 8)) return stop;

  const matches = frame.objects.filter(o => o.track_id === selected.track_id);
  if (matches.length !== 1) return stop;
  const target = matches[0];
  if (target.label !== selected.label || !(target.score >= 0.6 && target.score <= 1)) return stop;
  const [left, top, right, bottom] = target.bbox;
  if (!(0 < left && left < right && right < width && 0 < top && top < bottom && bottom < height))
    return stop;
  const size = Math.max((bottom - top) / height, (right - left) / width);
  const depth = target.distance_m;
  if (size >= 0.65 || (depth != null && !(Number.isFinite(depth) && depth > 0.8))) return stop;

  // Align first, then approach. Never reverse to recover a missing target.
  const offset = (left + right) / width - 1;
  if (Math.abs(offset) > 0.12) {
    const turn = Math.min(20, Math.round(40 * Math.abs(offset)));
    return { speedPct: 0, turnPct: Math.sign(offset) * turn };
  }
  const gap = depth == null ? (0.32 - size) * 80 : (depth - 1.2) * 20;
  return gap < 2 ? stop : { speedPct: Math.min(15, Math.round(gap)), turnPct: 0 };
}

export function followPreview(
  frame: VisionResult | null,
  selected: Pick<VisionObject, "label" | "track_id">,
  now: number,
  language = "pl",
) {
  const mode = language.startsWith("pl") ? "Symulacja" : "Simulation";
  const { speedPct, turnPct } = simulateFollow(frame, selected, now);
  const prefix = mode + " · ";
  if (turnPct) return prefix + (turnPct < 0 ? "← " : "→ ") + Math.abs(turnPct) + "%";
  return prefix + (speedPct ? "↑ " + speedPct + "%" : "STOP");
}
