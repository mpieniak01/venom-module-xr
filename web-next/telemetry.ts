import type { SessionCheck } from "./check";
const key = "venom.xr.last.v1";

export function lastReport() {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

export function recorder(check: SessionCheck, video: HTMLVideoElement) {
  const id = crypto.randomUUID();
  const start = performance.now();
  const remote = document.querySelector('meta[name="venom-xr-telemetry"]');
  let seq = 0,
    last = -Infinity,
    previous = "",
    width = 0,
    height = 0;
  function save(
    event: "start" | "sample" | "hidden" | "visible" | "pagehide" | "end",
  ) {
    const now = performance.now();
    const flags = {
      left: check.left,
      right: check.right,
      both: check.both,
      video: check.video,
      combined: check.combined,
      movement: check.movement,
      stop: check.stop,
      movingWithVideo: check.movingWithVideo,
    };
    const signature = JSON.stringify(flags);
    if (event === "sample" && signature === previous && now - last < 5000)
      return;
    previous = signature;
    last = now;
    if (video.videoWidth) {
      width = video.videoWidth;
      height = video.videoHeight;
    }
    const snapshot = {
      id,
      seq: ++seq,
      event,
      elapsedMs: Math.round(now - start),
      frames: check.frames,
      jointSamples: check.jointSamples,
      width,
      height,
      ...flags,
    };
    const report =
      new Date().toLocaleString("pl-PL") +
      " · " +
      (event === "end" ? "zakończona" : "zapis częściowy") +
      " · " +
      check.summary();
    try {
      localStorage.setItem(key, report);
    } catch {
      /* The preview can still write to disk. */
    }
    if (remote)
      void fetch("/xr/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshot),
        keepalive: true,
      }).catch(() => {});
    return report;
  }
  const hide = () => save("pagehide");
  window.addEventListener("pagehide", hide);
  save("start");
  return {
    save,
    finish() {
      window.removeEventListener("pagehide", hide);
      return save("end")!;
    },
  };
}
