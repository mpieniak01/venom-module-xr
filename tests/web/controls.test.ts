import test from "node:test";
import assert from "node:assert/strict";
import { Simulator, hands, stick, type Pad } from "../../web-next/controls.ts";

function pad(x = 0, y = 0, button = -1): Pad {
  return {
    mapping: "xr-standard",
    axes: [0, 0, x, y],
    buttons: Array.from({ length: 6 }, (_, i) => ({
      pressed: i === button,
      value: Number(i === button),
      touched: false,
    })),
  };
}
test("Touch handedness, deadzone, no hand tracking or stale devices", () => {
  const left = pad(0.1, -1);
  const sources = [
    { handedness: "left", gamepad: left },
    { handedness: "right", gamepad: pad(), hand: {} },
    { handedness: "right", gamepad: { ...pad(), connected: false } },
  ] as XRInputSource[];
  assert.deepEqual(
    hands(sources, (source) => source !== sources[2]),
    { left },
  );
  assert.deepEqual(stick(left), [0, 1]);
});
test("trigger requires release after tracking loss, STOP or a long frame", () => {
  const sim = new Simulator();
  const idle = { left: pad(0, -1), right: pad() };
  const run = { ...idle, right: pad(0, 0, 0) };
  sim.step(run, 0.1);
  assert.equal(sim.y, 0);
  for (const interruption of [
    () => sim.step({}, 0.1),
    () => sim.step(run, 1),
    () => sim.step({ ...idle, right: pad(0, 0, 5) }, 0.1),
  ]) {
    sim.step(idle, 0.1);
    sim.step(run, 0.1);
    assert.ok(sim.moving);
    const before = sim.y;
    interruption();
    sim.step(run, 0.1);
    assert.equal(sim.y, before);
    assert.ok(!sim.moving);
  }
});
test("screen stays bounded and A restores defaults", () => {
  const s = new Simulator();
  for (let i = 0; i < 50; i++) s.step({ left: pad(), right: pad(1, -1) }, 0.1);
  assert.equal(s.distance, 3.8);
  assert.equal(s.height, 0.65);
  s.step({ left: pad(), right: pad(0, 0, 4) }, 0.1);
  assert.equal(s.distance, 2.45);
  assert.equal(s.height, 0);
});
