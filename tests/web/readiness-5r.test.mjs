import test from "node:test";
import assert from "node:assert/strict";
import { assess, assessPC } from "./readiness-5r.mjs";

const since = "2026-01-01T10:00:00Z";
const held = {
  phase: "active", mode: 1000, drive: "stop_sent",
  reserved: "reserved", media: false, generation: 1,
};
function fixture() {
  const session = crypto.randomUUID();
  const rows = ["start", "sample", "sample", "end"].map((event, i) => ({
    event, id: session, emulated: true, seq: i + 1,
    received: new Date(Date.parse(since) + i * 61000).toISOString(),
    elapsedMs: i * 61000, frames: i * 1200, jointSamples: i * 500, dualStickSamples: i * 100,
    width: 800, height: 600, left: true, right: true, both: true, video: true,
    combined: true, movement: true, stop: true, movingWithVideo: true,
  }));
  const report = {
    phase: "5P", session, ok: true, started: since, blocked: 0, grants: 1000,
    before: held, after: { ...held }, mediaHTTP: 202,
    faults: [
      ["1", "obraz zatrzymany"],
      ["2", "brak kontrolera"],
      ["3", "brak połączenia"],
      ["pause", "brak obrazu"],
    ].map(([key, reason]) => ({
      key, reason: "STOP · " + reason, recovery: "STOP · puść gaz i wycentruj drążki",
    })),
    end: structuredClone(rows.at(-1)),
    metrics: {
      controls: Object.fromEntries(["leftStick", "rightStick", "gas", "brake"].map(
        (key) => [key, { press: { n: 130 }, release: { n: 130 }, missed: 0, fresh: 260 }],
      )),
      durationMs: 180000, callbacks: 3500, total: 3600, dropped: 10,
      cycles: 130, movingCycles: 130, brakedCycles: 130, lockedCycles: 130,
      stableStream: true, stalls300: 0, freezes: 0,
    },
  };
  return { rows, report };
}

test("5R requires recorded 5P video and checks losses separately from virtual controls", () => {
  const { report, rows } = fixture();
  assert.deepEqual(assessPC(report, rows).missing, []);
  for (const change of [
    { phase: "5N/5O" }, { ok: false }, { blocked: 1 }, { grants: 0 },
    { after: { ...held, generation: 2 } }, { mediaHTTP: 409 },
    { faults: [...report.faults.slice(1), report.faults[1]] },
    { end: { ...report.end, frames: 1234 } },
  ]) assert(assessPC({ ...report, ...change }, rows).missing.length);
  for (const change of [
    { controls: { ...report.metrics.controls, brake: { ...report.metrics.controls.brake, fresh: 259 } } },
    { controls: {} }, { dropped: -1 }, { durationMs: 179999 }, { movingCycles: 129 }, { brakedCycles: 129 },
    { lockedCycles: 129 }, { stalls300: 1 }, { freezes: null }, { stableStream: false },
  ]) {
    const metrics = { ...report.metrics, ...change };
    const result = assessPC({ ...report, metrics }, rows);
    assert(result.missing.length);
    assert.equal(result.quality.stable, !("stalls300" in change || "freezes" in change || "stableStream" in change));
  }
  for (const changed of [
    rows.slice(1), rows.slice(0, -1), rows.toSpliced(1, 1),
    rows.toSpliced(1, 0, rows[1]), rows.map((row) => ({ ...row, emulated: false })),
    rows.with(1, { ...rows[1], frames: 9999 }),
  ]) assert(assessPC(report, changed).missing.length);
});

test("5R accepts the current neutral prompt and rejects incomplete recovery", () => {
  const { report, rows } = fixture();
  for (const fault of report.faults)
    fault.recovery = "STOP · puść spusty i wycentruj drążki";
  assert.deepEqual(assessPC(report, rows).missing, []);
  report.faults[0].recovery = "STOP · puść spusty";
  assert(assessPC(report, rows).missing.includes("Brak czterech blokad po zakłóceniach"));
});

test("5R cannot replace a new physical session with a PC run or an older successful pair", () => {
  const gate = {
    automatic: [{ at: since, missing: [] }], paired: true,
    physical: { at: since, missing: [] }, invalid: 0, issues: [],
  };
  const pc = { missing: [] };
  assert(assess(gate, pc, since).evidenceComplete);
  assert(!assess(gate, assessPC(undefined, []), since).evidenceComplete);
  assert(!assess({ ...gate, physical: null }, pc, since).evidenceComplete);
  assert(!assess(gate, pc, "2026-01-01T10:01:00Z").evidenceComplete);
  assert(!assess({ ...gate, paired: false }, pc, since).evidenceComplete);
  gate.automatic.push({ at: "2026-01-01T10:02:00Z", missing: ["8/8"] });
  const result = assess(gate, pc, since);
  assert(!result.evidenceComplete);
  assert.equal(result.completed.length, 1);
  assert.equal(result.incomplete.length, 1);
});
