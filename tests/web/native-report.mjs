// node tests/web/native-report.mjs 2026-12-20T14:04:36Z [directory]
// One UTC day. Print aggregates only, never raw IDs, exception text or input rows.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { valid, validEntry } from "../../web-next/records.mjs";

const [, , since, dir = join(homedir(), ".local/state/venom-xr")] =
  process.argv;
function utc(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))
    return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 19) === value.slice(0, 19)
    ? time
    : NaN;
}
const from = utc(since);
if (!Number.isFinite(from)) {
  console.error(
    "node tests/web/native-report.mjs YYYY-MM-DDTHH:mm:ssZ [katalog]",
  );
  process.exit(2);
}
const day = since.slice(0, 10);
const issues = [];
const skipped = { invalid: 0, emulated: 0, other: 0 };

async function groups(suffix, validate) {
  const name = day + suffix;
  let text;
  try {
    text = await readFile(join(dir, name), "utf8");
  } catch {
    issues.push("Brak odczytu " + name);
    return [];
  }
  const byId = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const {
        received,
        quest,
        emulated = false,
        ...payload
      } = JSON.parse(line);
      const time = utc(received);
      if (time < from) continue;
      if (
        !Number.isFinite(time) ||
        !received.startsWith(day) ||
        typeof emulated !== "boolean" ||
        !validate(payload)
      ) {
        skipped.invalid++;
        continue;
      }
      if (emulated || payload.trial?.auto) {
        skipped.emulated++;
        continue;
      }
      if (quest !== true) {
        skipped.other++;
        continue;
      }
      const { id } = payload;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push({ ...payload, received, time });
    } catch {
      skipped.invalid++;
    }
  }
  return [...byId.values()].map((rows) => rows.sort((a, b) => a.seq - b.seq));
}

const entries = await groups(".entry.jsonl", validEntry);
const sessions = await groups(".jsonl", valid);
const stages = entries.flat();
const clicks = entries.filter((rows) => rows.some((r) => r.stage === "click"));
const attempts = clicks.map((rows) => {
  const step = (name) => rows.find((r) => r.stage === name);
  const click = step("click");
  const required = [
    "click",
    "request",
    "granted",
    "import",
    "renderer",
    "binding",
    "bound",
    "frame",
  ];
  const complete = required.every(
    (name, i) =>
      step(name) && (!i || step(name).seq > step(required[i - 1]).seq),
  );
  return {
    at: click.received,
    activated: click.trusted && click.activation && click.secure && click.xr,
    rejected: !!step("rejected") || !!step("failed"),
    last: rows.at(-1).stage,
    complete,
    // recorder.start is called between renderer and binding. Server writes
    // can arrive out of order. Never pick one session among several matches.
    anchor: step("binding")?.time,
  };
});

const near = (a, rows) =>
  rows[0].event === "start" && Math.abs(rows[0].time - a.anchor) <= 2000;
function analyze(rows) {
  const last = rows.at(-1);
  const { training: t, trial, touch } = last;
  const missing = [];
  const matches = attempts.filter((a) => near(a, rows));
  const entry = matches[0];
  if (
    matches.length !== 1 ||
    sessions.filter((s) => near(entry, s)).length !== 1
  )
    missing.push("Brak jednoznacznego powiązania wejścia z sesją w oknie ±2 s");
  else {
    if (!entry.activated)
      missing.push("Brak aktywnego zaufanego kliknięcia WebXR");
    if (!entry.complete || entry.rejected)
      missing.push("Niepełna sekwencja click → granted → frame");
  }
  if (rows[0].event !== "start" || rows.some((r, i) => r.seq !== i + 1))
    missing.push("Brak początku, luka lub duplikat sekwencji sesji");
  if (rows.some((r) => r.trial?.auto !== false || r.training?.robot !== "sim"))
    missing.push("Brak ręcznego testu Touch na torze symulacji");
  const manual = !missing.length;
  const both = rows.some((r) => r.touch?.left.tracked && r.touch.right.tracked);
  if (!both) missing.push("Brak próbki śledzenia obu Touch w danych wejść");
  if (!t?.joint) missing.push("Brak obu Touch ze świeżym obrazem");
  if (!touch?.dual || !t?.dual || !last.movement)
    missing.push("Brak obu drążków w ruchu ze świeżym obrazem");
  if (!(touch?.left.peaks[2] >= 10 && touch?.right.peaks[2] >= 10))
    missing.push("Brak gazu lub hamulca");
  const hidden = rows.find((r) => r.event === "hidden");
  if (
    !rows.some((r) => r.event === "visible" && r.seq > hidden?.seq) ||
    !t?.resumed ||
    !t.afterJoint ||
    !t.afterDual
  )
    missing.push(
      t?.afterJoint
        ? "Brak ruchu z oboma drążkami na nowych klatkach po powrocie"
        : "Brak próbek obu Touch na nowych klatkach po powrocie",
    );
  if (!last.resume?.replies || last.resume.expired !== 0)
    missing.push("Brak potwierdzenia nadzoru bez wygaśnięć po wznowieniu");
  if (trial?.passed !== 8) missing.push("Nie zaliczono 8 kroków HUD");
  if (last.event !== "end") missing.push("Brak końca sesji");
  return {
    at: rows[0].received,
    end: last.received,
    manual,
    both,
    steps: trial?.passed ?? null,
    bestStep: rows.reduce(
      (best, row) => Math.max(best, row.trial?.passed ?? 0),
      0,
    ),
    dualInputFrames: touch?.dual,
    brakeSamples: rows.filter((row) => row.touch?.status === "STOP · hamulec")
      .length,
    bothTriggerSamples: rows.filter(
      ({ touch }) => touch?.left.values[2] > 10 && touch.right.values[2] > 10,
    ).length,
    resumes: t?.resumed,
    frames: t?.frames,
    joint: t?.joint,
    dual: t?.dual,
    afterJoint: t?.afterJoint,
    afterDual: t?.afterDual,
    resumeExpiries: last.resume?.expired,
    missing,
  };
}

const training = sessions
  .filter((rows) => rows.some((r) => r.training))
  .map(analyze);
const ready = stages.filter((r) => r.stage === "ready");
if (!attempts.length) issues.push("Brak kliknięcia wejścia do VR na Queście");
if (!attempts.some((a) => a.complete))
  issues.push("Brak potwierdzonej pierwszej klatki WebXR");
if (!training.length) issues.push("Brak natywnej sesji treningowej Questa");
const manualAttempt = training.some((r) => r.manual);
const passed = training.some((r) => !r.missing.length);
console.log(
  JSON.stringify(
    {
      since,
      day,
      manualAttempt,
      passed,
      issues,
      skipped,
      lastReady: ready.at(-1)?.received,
      lastStage: stages.sort((a, b) => a.time - b.time).at(-1)?.stage,
      attempts: attempts.map(({ anchor, ...attempt }) => attempt),
      otherQuestSessions: sessions.length - training.length,
      training,
      note: "Wynik dotyczy zgodności telemetrii z próbą #touch. UA, gest i wejścia WebXR nie identyfikują sprzętu ani fragmentu URL. Powiązanie plików jest czasowe.",
    },
    null,
    2,
  ),
);
process.exitCode = passed ? 0 : 1;
