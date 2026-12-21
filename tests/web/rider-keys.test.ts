import test from "node:test";
import assert from "node:assert/strict";
import { RiderKeys } from "../../web-next/rider-keys.ts";
import { RiderTouch } from "../../web-next/rider-touch.ts";
import { SafetyGate, Simulator } from "../../web-next/controls.ts";

test("USB idle and a held key at entry never arm. A fresh space requires the grip gesture", () => {
  const keys = new RiderKeys(), touch = new RiderTouch();
  let requests = 0;
  const panel = { state: "ready" as const, arm() { requests++; }, stop() {} };
  const frame = (time: number, code: string) => {
    keys.sample(code, time, true, false);
    touch.update(panel, keys.read(time), time, true);
  };
  for (let i = 0; i <= 800; i += 40) frame(i, "Space");
  for (let i = 840; i <= 1640; i += 40) frame(i, "F13");
  for (let i = 1680; i <= 2360; i += 40) frame(i, "Space");
  assert.equal(requests, 0);
  frame(2400, "Space");
  assert.equal(requests, 1);
  assert.equal(touch.blocked, true);
  keys.sample("F13", 2440, false, false);
  touch.update({ ...panel, state: "armed" }, keys.read(2440), 2440, true);
  assert.equal(touch.blocked, false);
});

test("USB simulated sticks use the normal guard, one bounded pulse per press", () => {
  for (const [code, vx, yaw] of [
    ["ArrowUp", 0.45, 0], ["ArrowDown", -0.45, 0],
    ["ArrowLeft", 0, -0.45], ["ArrowRight", 0, 0.45],
  ] as const) {
    const keys = new RiderKeys(), sim = new Simulator(new SafetyGate());
    sim.robot = "rider";
    const frame = (time: number, key: string, enabled = true, connected = true) => {
      keys.sample(key, time, false, enabled);
      sim.step(keys.read(time), 0.02, {time, frame: time + 1, connected}, enabled);
    };
    frame(0, "F13");
    frame(20, code, false);
    frame(40, code);
    assert.equal(sim.moving, false);
    frame(60, "F13");
    for (let i = 80; i < 430; i += 50) {
      frame(i, code);
      const peak = Math.min(0.45, (i - 30) / 500);
      assert.equal(+sim.speed.toFixed(4), Math.sign(vx) * peak);
      assert.equal(+sim.spin.toFixed(4), Math.sign(yaw) * peak);
    }
    for (let i = 430; i < 880; i += 50) {
      frame(i, code);
      assert.equal(sim.moving, false);
    }
    frame(880, "F13");
    frame(900, code);
    assert.equal(sim.moving, true);
    frame(920, "F13");
    assert.equal(sim.moving, false);
    frame(940, code, true, false);
    assert.equal(sim.moving, false);
  }
});

test("no replay after USB loss, STOP or a change of keys without release", () => {
  for (const stop of ["KeyB", "Escape", "timeout"]) {
    const k = new RiderKeys();
    k.sample("F13", 0, false, true);
    k.sample("ArrowUp", 10, false, true);
    k.sample("ArrowLeft", 20, false, true);
    assert.equal(k.read(20).right?.buttons[0].value, 0);
    if (stop !== "timeout") k.sample(stop, 21, false, true);
    k.sample("F13", 170, false, true);
    k.sample("ArrowUp", 180, false, true);
    assert.deepEqual(k.read(180), {});
    assert.equal(k.expired(180), true);
  }
});
