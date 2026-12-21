import test from "node:test";
import assert from "node:assert/strict";
import { followPreview, simulateFollow } from "../../web-next/follow-preview.ts";

const target = { label: "Loona", track_id: 3, score: 0.9, bbox: [45, 45, 55, 55], distance_m: null };
const frame = { width: 100, height: 100, captured_ms: 10, objects: [target] };
const step = (changes, settings, now = 15) =>
  followPreview({ ...frame, objects: [{ ...target, ...changes }], ...settings }, target, now);
const stop = "Symulacja · STOP";

test("closed loop converges from both sides with fresh observations and holds", () => {
  for (const goalX of [-1.4, 1.4]) {
    let x = 0, z = 0, yaw = 0, holds = 0, turns = 0;
    for (let tick = 0; tick < 300; tick++) {
      const dx = goalX - x, dz = 3 - z;
      const range = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz) - yaw;
      const cx = 50 + 50 * Math.tan(bearing);
      const radius = 10 / range;
      const observation = {
        ...target, distance_m: range, bbox: [cx - radius, 50 - radius, cx + radius, 50 + radius],
      };
      const now = tick * 100;
      const { speedPct, turnPct } = simulateFollow({
        ...frame, captured_ms: now, objects: [observation],
      }, target, now + 10);
      assert.ok(speedPct >= 0 && speedPct <= 15 && Math.abs(turnPct) <= 20);
      assert.equal(speedPct * Math.abs(turnPct), 0);
      if (turnPct) turns++;
      if (!speedPct && !turnPct) {
        assert.ok(range >= 1.2 && range < 1.3);
        assert.ok(Math.abs(Math.tan(bearing)) <= 0.12);
        holds++;
      }
      // 100 ms integration. Virtual full-scale speed 1 m/s and yaw rate 2 rad/s.
      yaw += turnPct * 0.002;
      x += Math.sin(yaw) * speedPct * 0.001;
      z += Math.cos(yaw) * speedPct * 0.001;
    }
    assert.ok(holds >= 10 && turns > 0);
  }
});

test("follow aligns with the chosen track before closing the gap, then holds", () => {
  const second = { ...target, track_id: 4 };
  const path = [[1,40,11,50], [60,40,70,50], [45,45,55,55], [37,37,63,63], [30,30,70,70]];
  assert.deepEqual(path.map(bbox => followPreview({
    ...frame, objects: [second, { ...target, bbox }],
  }, target, 40, "en")), ["← 20%", "→ 12%", "↑ 15%", "↑ 5%", "STOP"].map(s => "Simulation · " + s));
});

test("follow rejects a changed, lost or ambiguous target and unusable pictures", () => {
  for (const changes of [{ track_id: 4 }, { label: "Rider" }, { score: 0.55 },
    { bbox: [0, 30, 40, 50] }, { bbox: [1, 2, 98, 99] }, { bbox: [5, 6, 4, 9] }])
    assert.equal(step(changes), stop);
  for (const settings of [{ objects: [] }, { objects: [target, target] }, { width: 0 },
    { quality: { state: "too_dark" } }, { quality: { state: "low_light", luma_median: 6 } }])
    assert.equal(step({}, settings), stop);
  for (const now of [9, 510, NaN]) assert.equal(step({}, {}, now), stop);
  assert.equal(followPreview(null, target, 50), stop);
});

test("follow respects measured range and never proposes reverse", () => {
  for (const distance_m of [NaN, Infinity, -1, 0.6, 1.2]) assert.equal(step({ distance_m }), stop);
  assert.equal(step({ distance_m: 1.6 }), "Symulacja · ↑ 8%");
  assert.equal(step({ distance_m: 5 }), "Symulacja · ↑ 15%");
});
