import { liveErrors } from "./rider-live";
import { trialLabel, type TrialReport } from "./trial";
import type { SessionCheck } from "./check";
import type { Hands, Pad } from "./controls";
const percent = (n = 0) =>
  Number.isFinite(n) ? Math.round(Math.max(-1, Math.min(1, n)) * 100) : 0;
function padState(press: (index: number) => void) {
  let tracked = false,
    seen = false,
    losses = 0,
    returns = 0,
    mask = 0;
  const peaks = [0, 0, 0, 0],
    presses = [0, 0, 0, 0, 0];
  return (p?: Pad) => {
    if (tracked && !p) losses++;
    if (!tracked && p && seen) returns++;
    tracked = !!p;
    seen ||= tracked;
    const values = [
      percent(p?.axes[2]),
      percent(p?.axes[3]),
      percent(p?.buttons[0]?.value),
      percent(p?.buttons[1]?.value),
    ];
    values.forEach((v, i) => (peaks[i] = Math.max(peaks[i], Math.abs(v))));
    let next = 0;
    [0, 1, 3, 4, 5].forEach((index, i) => {
      if (p?.buttons[index]?.pressed) {
        next |= 1 << i;
        if (!(mask & (1 << i))) {
          presses[i]++;
          press(i);
        }
      }
    });
    if (p) mask = next;
    return {
      tracked,
      values,
      peaks: [...peaks],
      presses: [...presses],
      mask: next,
      losses,
      returns,
    };
  };
}
export function touchProbe() {
  const start = performance.now(),
    history: number[][] = [];
  function record(i: number) {
    history.push([Math.round(performance.now() - start), i]);
    if (history.length > 8) history.shift();
  }
  const left = padState(record),
    right = padState((i) => record(i + 5));
  let dual = 0,
    lastStop = "",
    state = { left: left(), right: right(), dual, lastStop, status: "Start" };
  return {
    sample(input: Hands, status: string, bothActive = false) {
      if (bothActive) dual++;
      if (
        status.startsWith("STOP") &&
        !status.includes("wyjście") &&
        !status.includes("wycentruj")
      )
        lastStop = status;
      state = {
        left: left(input.left),
        right: right(input.right),
        dual,
        lastStop,
        status,
      };
    },
    snapshot: () => ({ ...state, history: [...history] }),
  };
}
export type TouchReport = ReturnType<ReturnType<typeof touchProbe>["snapshot"]>;
const key = "venom.xr.last.v1";
const riderKey = "venom.xr.rider.quest.v1";

export function lastReport(riderOnly = false) {
  try {
    if (riderOnly) return localStorage.getItem(riderKey) || "";
    const previous = localStorage.getItem(key) || "";
    // Legacy USB bench reports used the production origin and lacked provenance.
    return previous.includes("Rider-Pi · kamera · ") ? "" : previous;
  } catch {
    return "";
  }
}

export const trainingNames = {
  sim: "Tor swobodny",
  loona: "Loona",
  rider: "Rider-Pi",
} as const;
export type TrainingStats = {
  robot?: keyof typeof trainingNames;
  frames: number;
  joint: number;
  dual: number;
  hidden: number;
  resumed: number;
  afterJoint: number;
  afterDual: number;
};
export function recorder(
  check: SessionCheck,
  video: HTMLVideoElement,
  send: (item: object) => Promise<void>,
  emulate = false,
  offlineStats?: () => string,
  trainingStats?: () => TrainingStats,
  touches?: () => TouchReport,
  progress?: () => TrialReport,
  timing?: () => import("./resume").ResumeReport | undefined,
  rider?: { frames: number; renderTicks: number; renderedFrames: number; width: number; height: number; accepted: number; report?: import("./rider-live").RiderReport },
  pilot?: { readonly accepted: number; readonly totalAccepted: number },
) {
  const id = crypto.randomUUID();
  const start = performance.now();
  let lastStep: number | undefined;
  let seq = 0,
    last = -Infinity,
    previous = "",
    width = 0,
    height = 0;
  function save(
    event: "start" | "sample" | "hidden" | "visible" | "pagehide" | "end",
    signal = 0,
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
    const training = trainingStats?.();
    const touch = touches?.();
    const trial = progress?.();
    const loona = pilot ? { speed: pilot.accepted, moves: pilot.totalAccepted } : undefined;
    if (
      touch &&
      event === "sample" &&
      now - last < 250 &&
      trial?.passed === lastStep
    )
      return;
    lastStep = trial?.passed;
    const signature = JSON.stringify([
      flags,
      rider?.report,
      signal,
      loona,
      trial,
      touch,
      check.dualStickSamples > 0,
      training && [
        training.robot,
        training.joint > 0,
        training.dual > 0,
        training.afterJoint > 0,
        training.afterDual > 0,
      ],
    ]);
    if (
      event === "sample" &&
      signature === previous &&
      now - last < (touch ? 1000 : 5000)
    )
      return;
    previous = signature;
    last = now;
    if (rider) {
      width = rider.width;
      height = rider.height;
    } else if (video.videoWidth) {
      width = video.videoWidth;
      height = video.videoHeight;
    }
    const resume = event === "end" ? timing?.() : undefined;
    const snapshot = {
      ...(loona ? { loona } : {}),
      ...(rider ? { riderHolds: rider.accepted, ...(rider.report ? { riderAck: rider.report } : {}) } : {}),
      ...(rider?.report ? { riderVideo: { decoded: rider.frames, ticks: rider.renderTicks, shown: rider.renderedFrames } } : {}),
      ...(resume ? { resume } : {}),
      id,
      signal,
      seq: ++seq,
      event,
      elapsedMs: Math.round(now - start),
      frames: check.frames,
      jointSamples: check.jointSamples,
      dualStickSamples: check.dualStickSamples,
      width,
      height,
      ...flags,
      ...(training ? { training } : {}),
      ...(touch ? { touch } : {}),
      ...(trial ? { trial } : {}),
    };
    const report =
      (emulate ? "Emulator Quest 3 · " : "") +
      new Date().toLocaleString("pl-PL") +
      " · " +
      (event === "end" ? "zakończona" : "zapis częściowy") +
      " · " +
      (offlineStats ? (rider?.report ? (emulate ? "Rider-Pi · PC · " : "Rider-Pi · WebXR · ")
        : rider ? "DemoPi · symulacja · " : "Tor offline · ") + offlineStats() : check.summary()) +
      (rider?.report ? " · Panel " + rider.report.panel +
        (rider.report.arm ? " · Włączono jazdę" : rider.report.error ? " · Brak potwierdzenia włączenia jazdy" : " · Tylko podgląd") +
        (rider.report.stop ? " · Pi potwierdził STOP" : rider.report.arm ? " · STOP niepotwierdzony" : "") +
        (rider.report.error ? " · " + (liveErrors[rider.report.error] || "Błąd połączenia z Rider-Pi") : "") : "") +
      (trial ? " · " + trialLabel(trial) : "") +
      (training?.robot
        ? " · Ostatni profil · " + trainingNames[training.robot]
        : "");
    try {
      if (rider?.report && !emulate) localStorage.setItem(riderKey, report);
      else localStorage.setItem(key, report);
    } catch {
      /* The preview can still write to disk. */
    }
    void send(snapshot).catch(() => {});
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
