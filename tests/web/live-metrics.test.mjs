import test from "node:test";
import assert from "node:assert/strict";
import { distribution, measure, summarize } from "../../scripts/live-metrics.mjs";
test("4C omits unsupported timings and uses nearest rank", () => {
  assert.deepEqual(distribution([undefined, NaN, null, -5]), { n: 0 });
  assert.deepEqual(distribution([4, 1, 3, 2, NaN]), {
    n: 4,
    p50: 2,
    p95: 4,
    max: 4,
  });
});
test("4C counts missed releases, stale frames and stream changes", () => {
  const raw = {
    start: 100,
    end: 1100,
    total: 25,
    dropped: 1,
    firstFrameMs: 640,
    network: [],
    frames: [
      { t: 110, display: 120, received: 100, capture: 70 },
      { t: 150, display: 166, received: 140, capture: 170 },
      { t: 650, display: 667 },
    ],
    events: [
      { name: "gas", down: true, ms: 35, withFrame: true },
      { name: "gas", down: false },
    ],
    before: { id: "a", packetsLost: 3 },
    after: { id: "a", packetsLost: 4 },
  };
  const m = summarize(raw);
  assert.equal(m.fps, 24);
  assert.equal(m.stalls300, 2);
  assert.equal(m.longestGapMs, 500);
  assert.equal(m.estimatedCaptureToDisplayMs.n, 1);
  assert.equal(m.estimatedCaptureToDisplayMs.p50, 50);
  assert.equal(m.receiveToDisplayMs.n, 2);
  assert.equal(m.receiveToDisplayMs.max, 26);
  assert.equal(m.controls.gas.missed, 1);
  assert.equal(m.controls.gas.fresh, 1);
  assert.equal(m.lost, 1);
  assert.equal(m.freezes, null);
  assert.equal(summarize({ ...raw, changed: true }).lost, null);
  for (const counters of [{ total: -97 }, { dropped: -1 }, { dropped: 26 }]) {
    const interrupted = summarize({ ...raw, ...counters });
    assert.equal(interrupted.stableStream, false);
    assert.equal(interrupted.fps, null);
    assert.equal(interrupted.total, null);
    assert.equal(interrupted.dropped, null);
    assert.equal(interrupted.trailingGapMs, 450);
    assert.equal(interrupted.callbacks, 3);
  }
});

test("5P releases only the brake before checking the restart lock", async () => {
  const pressed = new Set();
  const snapshots = [];
  const page = {
    keyboard: {
      down: async (key) => pressed.add(key),
      up: async (key) => pressed.delete(key),
    },
    evaluate: async (_fn, pair) => {
      if (pair) {
        snapshots.push([pair, [...pressed]]);
        // A missing lock must remain visible even if movement and brake passed.
        return pair[0] !== "puść spusty";
      }
      return { frames: [], events: [], network: [], start: 0, end: 1250,
        total: 25, dropped: 0 };
    },
  };
  const m = await measure(page, 100, true);
  const keys = ["u", "w", "ArrowRight"];
  assert.deepEqual(snapshots, [
    [["Ruch wirtualny", "/movements · forward"], keys],
    [["STOP · hamulec", "/stop"], [...keys, "q"]],
    [["puść spusty", "/stop"], keys],
  ]);
  assert.equal(pressed.size, 0);
  assert.deepEqual([m.cycles, m.movingCycles, m.brakedCycles, m.lockedCycles], [1, 1, 1, 0]);
});
