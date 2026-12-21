import { appendFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const flags = [
  "left",
  "right",
  "both",
  "video",
  "combined",
  "movement",
  "stop",
  "movingWithVideo",
];
const counters = [
  "seq",
  "elapsedMs",
  "frames",
  "jointSamples",
  "dualStickSamples",
  "width",
  "height",
];
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const vector = (v, length, test) =>
  Array.isArray(v) && v.length === length && v.every(test);
function validPad(p) {
  return (
    !!p &&
    Object.keys(p).length === 7 &&
    typeof p.tracked === "boolean" &&
    count(p.losses) &&
    count(p.returns) &&
    p.returns <= p.losses &&
    count(p.mask) &&
    p.mask <= 31 &&
    vector(
      p.values,
      4,
      (n, i) => Number.isInteger(n) && n >= (i < 2 ? -100 : 0) && n <= 100,
    ) &&
    vector(p.peaks, 4, (n) => count(n) && n <= 100) &&
    vector(p.presses, 5, count)
  );
}
export function valid(v) {
  if (v && Object.hasOwn(v, "loona")) {
    const { loona, ...rest } = v;
    return !!loona && Object.keys(loona).length === 2 &&
      count(loona.moves) && count(loona.speed) && loona.speed <= 40 &&
      (!loona.speed || loona.moves > 0) && !!rest.touch &&
      !Object.hasOwn(rest, "riderHolds") && !rest.training && !rest.trial && valid(rest);
  }
  if (v && Object.hasOwn(v, "usbKeys")) {
    const { usbKeys, ...rest } = v;
    return usbKeys === true && !!rest.riderAck && !rest.emulated && valid(rest);
  }
  if (v && Object.hasOwn(v, "riderVideo")) {
    const { riderVideo: video, ...rest } = v;
    return !!rest.riderAck && !!video && Object.keys(video).length === 3 &&
      [video.decoded, video.ticks, video.shown].every(count) &&
      video.shown <= Math.min(video.ticks, video.decoded) && valid(rest);
  }
  if (v && Object.hasOwn(v, "riderAck")) {
    const { riderAck: ack, ...rest } = v;
    const directions = ["forward", "backward", "left", "right"];
    return !!ack && Object.keys(ack).length === 7 &&
      typeof ack.panel === "string" && /^[0-9a-f]{8}$/.test(ack.panel) &&
      ["preview", "arming", "armed", "stopped", "closed", "error"].includes(ack.state) &&
      typeof ack.error === "string" && /^[a-z0-9_]{0,48}$/.test(ack.error) &&
      [ack.arm, ack.stop].every(n => n === 0 || n === 1) && count(ack.release) &&
      !!ack.hold && Object.keys(ack.hold).length === 4 &&
      directions.every(key => count(ack.hold[key])) &&
      directions.reduce((sum,key) => sum + ack.hold[key], 0) === rest.riderHolds &&
      (!rest.riderHolds || ack.arm === 1) && valid(rest);
  }
  if (v && Object.hasOwn(v, "riderHolds")) {
    const { riderHolds, ...rest } = v;
    return count(riderHolds) && !!rest.touch && !rest.training && !rest.trial && valid(rest);
  }
  if (v && Object.hasOwn(v, "resume")) {
    const { resume: r, ...rest } = v;
    return (
      rest.event === "end" &&
      typeof rest.trial?.auto === "boolean" &&
      rest.training?.resumed > 0 &&
      !!r &&
      (Object.hasOwn(r, "moves")
        ? Object.keys(r).length === 8 &&
          rest.trial.auto &&
          Array.isArray(r.moves) &&
          r.moves.length <= 5 &&
          r.moves.every((row) => vector(row, 7, count))
        : Object.keys(r).length === 7) &&
      [
        "renderMax",
        "videoMax",
        "replyMax",
        "gapMax",
        "replies",
        "expired",
      ].every((k) => count(r[k])) &&
      Array.isArray(r.events) &&
      r.events.length === Math.min(r.expired, 3) &&
      r.events.every(
        (e) =>
          !!e &&
          Object.keys(e).length === 7 &&
          typeof e.late === "boolean" &&
          ["at", "age", "gap", "wait", "render", "video"].every((k) =>
            count(e[k]),
          ),
      ) &&
      valid(rest)
    );
  }
  if (v && Object.hasOwn(v, "trial")) {
    const { trial, ...rest } = v;
    return (
      !!rest.touch &&
      !!trial &&
      Object.keys(trial).length === 2 &&
      typeof trial.auto === "boolean" &&
      (!trial.auto || !!rest.training) &&
      count(trial.passed) &&
      trial.passed <= 8 &&
      valid(rest)
    );
  }
  if (v && Object.hasOwn(v, "touch")) {
    const { touch: t, ...rest } = v;
    return (
      (!!rest.training || Object.hasOwn(rest, "signal")) &&
      !!t &&
      Object.keys(t).length === 6 &&
      Array.isArray(t.history) &&
      t.history.length <= 8 &&
      t.history.every((e) => vector(e, 2, count) && e[1] < 10) &&
      validPad(t.left) &&
      validPad(t.right) &&
      count(t.dual) &&
      [t.status, t.lastStop].every(
        (s) =>
          typeof s === "string" &&
          /^[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻäöüÄÖÜß0-9 ·,%_←→/-]{0,80}$/.test(s),
      ) &&
      valid(rest)
    );
  }
  if (v && Object.hasOwn(v, "training")) {
    const { training, ...rest } = v;
    const keys = [
      "frames",
      "joint",
      "dual",
      "hidden",
      "resumed",
      "afterJoint",
      "afterDual",
    ];
    if (!training || typeof training !== "object" || Array.isArray(training))
      return false;
    const selected = Object.hasOwn(training, "robot");
    return (
      (!selected || ["sim", "loona", "rider"].includes(training.robot)) &&
      Object.keys(training).length === keys.length + Number(selected) &&
      keys.every((k) => Object.hasOwn(training, k) && count(training[k])) &&
      training.resumed <= training.hidden &&
      training.afterDual <= training.dual &&
      training.afterJoint <= training.joint &&
      training.afterDual <= training.afterJoint &&
      training.dual <= training.joint &&
      training.joint <= training.frames &&
      valid(rest)
    );
  }
  if (v && Object.hasOwn(v, "signal")) {
    const { signal, ...rest } = v;
    return (
      Number.isInteger(signal) && signal >= 0 && signal <= 7 && valid(rest)
    );
  }
  return (
    v &&
    typeof v === "object" &&
    Object.keys(v).length === flags.length + counters.length + 2 &&
    typeof v.id === "string" &&
    /^[a-f0-9-]{36}$/.test(v.id) &&
    ["start", "sample", "hidden", "visible", "pagehide", "end"].includes(
      v.event,
    ) &&
    flags.every((k) => typeof v[k] === "boolean") &&
    counters.every((k) => Number.isSafeInteger(v[k]) && v[k] >= 0)
  );
}

export function validEntry(v) {
  if (v && Object.hasOwn(v, "target")) {
    const { target, ...rest } = v;
    return target === "rider-live" && validEntry(rest);
  }
  return (
    !!v &&
    typeof v === "object" &&
    Object.keys(v).length === 12 &&
    typeof v.id === "string" &&
    /^[a-f0-9-]{36}$/.test(v.id) &&
    [
      "rider-visible",
      "rider-hidden",
      "outside",
      "camera",
      "ready",
      "unsupported",
      "pointer",
      "cancel",
      "click",
      "request",
      "waiting",
      "granted",
      "import",
      "renderer",
      "binding",
      "bound",
      "frame",
      "ended",
      "rejected",
      "failed",
    ].includes(v.stage) &&
    ["seq", "elapsedMs"].every(
      (k) => Number.isSafeInteger(v[k]) && v[k] >= 0,
    ) &&
    ["trusted", "activation", "secure", "focus", "visible", "xr"].every(
      (k) => typeof v[k] === "boolean",
    ) &&
    [true, false, null].includes(v.policy) &&
    typeof v.error === "string" &&
    /^[A-Za-z]{0,48}$/.test(v.error)
  );
}

export async function appendRecord(
  data,
  dir = join(homedir(), ".local/state/venom-xr"),
  quest = false,
) {
  if (!data || typeof data !== "object") return false;
  const { emulated = false, ...payload } = data;
  if (typeof emulated !== "boolean") return false;
  if (payload.usbKeys && (!quest || emulated)) return false;
  if (payload.trial?.auto && !emulated) return false;
  const entry = validEntry(payload);
  if (!entry && !valid(payload)) return false;
  if (
    JSON.stringify(data).length >
    (payload.resume ? 3072 : payload.touch ? 2048 : 1024)
  )
    return false;
  const received = new Date().toISOString();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await appendFile(
    join(dir, received.slice(0, 10) + (entry ? ".entry.jsonl" : ".jsonl")),
    JSON.stringify({
      received,
      ...data,
      ...(quest ? { quest: true } : {}),
    }) + "\n",
    { mode: 0o600, flush: true },
  );
  return true;
}
