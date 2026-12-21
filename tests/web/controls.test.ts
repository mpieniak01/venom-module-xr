import test from "node:test";
import assert from "node:assert/strict";
import {
  driveScale,
  ProfilePicker,
  SafetyGate,
  Simulator,
  hands,
  touchLoss,
  stick,
  type Pad,
} from "../../web-next/controls.ts";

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
test("Touch rejects incomplete or ambiguous input for either hand", () => {
  const valid = pad();
  const left = { handedness: "left", gamepad: valid };
  const right = { handedness: "right", gamepad: valid };
  const read = (...sources: unknown[]) => hands(sources as XRInputSource[], () => true);
  assert.equal(touchLoss(read(left, right, left)), "STOP · brak lewego Touch");
  assert.equal(touchLoss(read(right, left, right)), "STOP · brak prawego Touch");
  assert.equal(touchLoss(read(
    { ...left, gamepad: { ...valid, axes: [0, 0, NaN, 0] } },
    { ...right, gamepad: { ...valid, buttons: valid.buttons.slice(0, 4) } },
  )), "STOP · brak obu Touch");
  assert.equal(touchLoss(read(right, left)), "");
});
for (const robot of ["loona", "rider"] as const) {
  test(robot + " · Touch returns after pose loss only after neutral", () => {
    const sim = new Simulator(new SafetyGate());
    sim.select(robot);
    let frame = 0;
    function step(run = false, missing = "") {
      const sources = [
        { handedness: "right", gamepad: run ? pad(0, 0, 0) : pad() },
        { handedness: "left", gamepad: run ? pad(0, -1) : pad() },
      ] as XRInputSource[];
      const input = hands(sources, (source) => source.handedness !== missing);
      sim.step(input, 0.05, { time: frame * 50, frame: ++frame, connected: true });
      return input;
    }
    for (const side of ["left", "right"]) {
      step();
      step(true);
      assert.ok(sim.moving);
      const lost = step(true, side);
      assert.equal(touchLoss(lost), side === "left" ? "STOP · brak lewego Touch" : "STOP · brak prawego Touch");
      assert.ok(!sim.moving);
      step(true);
      assert.ok(!sim.moving);
      step();
      step(true);
      assert.ok(sim.moving);
      step(); // centering stops immediately
    }
  });
}
test("stick requires centering after tracking loss, STOP or a long frame", () => {
  const sim = new Simulator();
  const idle = { left: pad(), right: pad() };
  const run = { right: pad(0, 0, 0), left: pad(0, -1) };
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
test("head tilt without gas, click and A reset", () => {
  const s = new Simulator();
  const tilt = (v: number) => {
    for (let i = 0; i < 20; i++) s.step({ left: pad(), right: pad(0, v) }, 0.1);
  };
  s.step({ left: pad(), right: pad() }, 0.1);
  tilt(-1);
  assert.equal(s.pitch, 30);
  s.step({ left: pad(), right: pad(0, 0, 3) }, 0.1);
  assert.equal(s.pitch, 0);
  tilt(1);
  assert.equal(s.pitch, -30);
  s.step({ left: pad(), right: pad(0, 0, 4) }, 0.1);
  assert.equal(s.pitch, 0);
  assert.equal(s.y, 0);
});
test("analog drive, curve, reverse, isolated pivot and brake priority", () => {
  const s = new Simulator();
  const step = (left = pad(), right = pad()) => s.step({ left, right }, 0.1);
  const gas = pad(0, 0, 0),
    pivot = pad(1, 0, 0);
  gas.buttons[0].value = 0.5;
  step();
  step(pad(), gas);
  assert(!s.moving);
  step(pad(1), gas);
  assert(!s.moving);
  step(pad(1, -1), gas);
  assert.equal(s.speed, 0.5);
  assert(s.heading > 0);
  step(pad(0, 1), pivot);
  assert(!s.moving);
  step(pad(0, 1), pivot);
  assert(s.speed < 0);
  assert.equal(s.spin, 0);
  step(pad(), pivot);
  assert.equal(s.spin, 0.5);
  step(pad(), gas);
  step(pad(), pivot);
  assert.equal(s.speed, 0);
  assert(s.spin > 0);
  step(pad(0, 0, 0), pivot);
  assert(!s.moving);
  step(pad(), pivot);
  assert(!s.moving);
  step();
  step(pad(), pad(-1));
  assert(s.moving && s.spin < 0);
  step();
  step(pad(), pad(-1, 0, 0));
  assert(s.spin < 0);
});

test("boost deadzone, half travel, bounds and monotonicity", () => {
  for (const bad of [NaN, Infinity, -1, 1.01]) assert.equal(driveScale(bad), 0);
  assert.equal(driveScale(0), 0.6);
  assert.equal(driveScale(0.1), 0.6);
  assert.equal(driveScale(0.5), 0.8);
  assert.equal(driveScale(1), 1);
  for (let i = 1; i <= 100; i++)
    assert(driveScale(i / 100) >= driveScale((i - 1) / 100));
});

for (const robot of ["sim", "rider", "loona"] as const) {
  test(robot + " · stick drives, boost is optional, reversal passes through zero", () => {
    const sim = new Simulator();
    sim.select(robot);
    sim.continuousSteering = robot === "loona";
    const step = (left = pad(), right = pad(), frames = 1) => {
      for (let i = 0; i < frames; i++) sim.step({ left, right }, 0.02);
      return [sim.speed, sim.spin];
    };
    const forward = pad(0, -1), reverse = pad(0, 1);
    const boost = pad(0, 0, 0), half = pad(0, 0, 0);
    half.buttons[0].value = 0.5;
    const left = pad(-1), right = pad(1);
    step();
    assert.deepEqual(step(forward), [0.1, 0]);
    assert.deepEqual(step(forward, pad(), 5), [0.6, 0]);
    assert.deepEqual(step(forward, half, 3), [0.8, 0]);
    assert.deepEqual(step(forward, boost, 3), [1, 0]);
    assert.deepEqual(step(forward), [0.84, 0]);
    assert.deepEqual(step(forward, pad(), 2), [0.6, 0]);
    assert.deepEqual(step(reverse, left), [0, 0]);
    assert.deepEqual(step(reverse, left, 6), [-0.6, 0]);
    assert.deepEqual(step(pad(), left, 6), [0, -0.6]);
    assert.deepEqual(step(pad(), right), [0, 0]);
    assert.deepEqual(step(pad(), right, 6), [0, 0.6]);
    assert.deepEqual(step(pad(), boost), [0, 0]);
    assert.deepEqual(step(forward, boost, 11), [1, 0]);
    assert.deepEqual(step(pad(0, -1, 0), boost), [0, 0]);
    assert.deepEqual(step(forward), [0, 0]);
    step();
    assert.deepEqual(step(forward), [0.1, 0]);
    assert.deepEqual(step(pad(), boost), [0, 0]);
    assert.deepEqual(step(pad(0, -0.16)), [0, 0]);
    assert.deepEqual(step(pad(0, -0.58), pad(), 4).map(x => +x.toFixed(5)), [0.3, 0]);
  });
}

test("camera tilt and centering cannot leak sideways thumb motion into pivot", () => {
  const sim = new Simulator();
  sim.select("loona");
  sim.continuousSteering = true;
  const step = (right = pad(), left = pad()) => sim.step({ right, left }, 0.04);
  step();
  step(pad(0.7, -0.7));
  assert(sim.pitch > 0 && !sim.moving);
  step(pad(0.4, -0.1));
  assert(!sim.moving);
  step(pad(0.8, 0, 3));
  assert(!sim.moving && sim.pitch === 0);
  step();
  step(pad(-1, -0.25));
  assert(sim.spin < 0 && !sim.headActive);
  step(pad(-0.25, 1), pad(0, -1));
  assert(sim.speed > 0 && sim.spin === 0 && sim.pitch < 0);
});

test("no ramp accumulation while awaiting permission or after invalid input", () => {
  const sim = new Simulator();
  const idle = { left: pad(), right: pad() };
  const drive = { ...idle, left: pad(0, -1) };
  sim.step(idle, 0.02);
  for (let i = 0; i < 50; i++) sim.step(drive, 0.02, undefined, false);
  assert.equal(sim.speed, 0);
  assert.equal(sim.command, 0.1);
  sim.step(drive, 0.02);
  assert(sim.speed <= 0.2 && sim.speed > 0);
  for (const bad of [NaN, 1.01, Infinity]) {
    sim.step({ ...drive, right: pad(bad) }, 0.02);
    assert(!sim.moving && !sim.command);
    sim.step(drive, 0.02);
    assert(!sim.moving);
    sim.step(idle, 0.02);
    sim.step(drive, 0.02);
    assert.equal(sim.speed, 0.1);
  }
});

test("B blocks a deflected stick through release until neutral", () => {
  const sim = new Simulator();
  const idle = { left: pad(), right: pad() };
  const forward = { right: pad(0, 0, 0), left: pad(0, -1) };
  sim.step(idle, 0.05);
  sim.step(forward, 0.05);
  assert.ok(sim.moving);
  const before = sim.y;
  sim.step({ ...forward, right: pad(0, 0, 5) }, 0.05);
  assert.equal(sim.moving, false);
  sim.step(forward, 0.05);
  assert.equal(sim.moving, false);
  assert.equal(sim.y, before);
  sim.step(idle, 0.05);
  sim.step(forward, 0.05);
  assert.ok(sim.y > before);
});

for (const [reason, change] of Object.entries({
  left: { left: undefined },
  right: { right: undefined },
  disconnected: { connected: false },
  missing: { frame: undefined },
  stalled: { time: 340, frame: 3 },
  pause: { seconds: 0.201 },
  stop: { right: pad(0, 0, 5) },
  brake: { left: pad(0, -1, 0) },
})) {
  test("guard latches after " + reason, () => {
    const sim = new Simulator(new SafetyGate());
    const right = pad(0, 0, 0),
      left = pad(0, -1);
    const feed = { time: 40, frame: 3, connected: true };
    sim.step({ left, right }, 0.02, feed);
    assert.equal(sim.moving, false);
    sim.step({ left: pad(), right: pad() }, 0.02, feed);
    sim.step({ left, right }, 0.02, feed);
    assert(sim.moving);
    const y = sim.y;

    const fault = { left, right, seconds: 0.02, ...feed, ...change };
    sim.step(fault, fault.seconds, fault);
    assert.equal(sim.moving, false);
    const recovered = { ...feed, time: 360, frame: 4 };
    sim.step({ left, right }, 0.02, recovered);
    sim.step({ left: pad(), right }, 0.02, recovered);
    sim.step({ left, right }, 0.02, recovered);
    assert.equal(sim.y, y);
    sim.step({ left: pad(), right: pad() }, 0.02, recovered);
    sim.step({ left, right }, 0.02, recovered);
    assert(sim.y > y);
  });
}

test("profile picker requires idle, fresh clicks and centered sticks", () => {
  const menu = new ProfilePicker(),
    idle = { left: pad(), right: pad() },
    click = { ...idle, left: pad(0, 0, 3) };
  const update = (input: typeof idle) => menu.update(input, "sim", true);
  update(idle);
  update({ ...click, right: pad(0, 0, 0) });
  assert.equal(menu.choice, undefined);
  update(idle);
  update(click);
  assert.equal(menu.choice, "sim");
  update({ ...idle, left: pad(1) });
  update({ ...idle, left: pad(1) });
  assert.equal(menu.choice, "loona");
  assert.equal(update({ ...click, right: pad(0, 0, 0) }), "sim");
  update(idle);
  assert.equal(update(click), "loona");
  assert.equal(menu.choice, undefined);
  update(idle);
  update(click);
  menu.update({}, "sim", true);
  assert.equal(menu.choice, undefined);
});
test("device profiles restrict controls and reset virtual pose at change", () => {
  const sim = new Simulator();
  const step = (left = pad(), right = pad()) => sim.step({ left, right }, 0.1);
  sim.select("loona");
  step();
  step(pad(), pad(0, -1));
  assert(sim.pitch > 0);
  const start = sim.pitch;
  step(pad(0, -0.6), pad(0, -1, 0));
  assert.equal(sim.speed, 0.5);
  assert.equal(sim.pitch, start);
  step(pad(1, -1), pad(0, 0, 0));
  assert(!sim.moving);
  step(pad(0, -1), pad(-1, 0, 0));
  assert.equal(sim.speed, 0.5);
  step(pad(1), pad(-1, 0, 0));
  assert.equal(sim.spin, -0.5);
  step(pad(), pad(1, 0, 0));
  assert.equal(sim.spin, 0);
  step(pad(), pad(1, 0, 0));
  assert.equal(sim.spin, 0.5);
  sim.select("rider");
  assert(!sim.moving);
  assert.equal(sim.y, 0);
  assert.equal(sim.pitch, 0);
  step();
  step(pad(), pad(0, -1));
  assert.equal(sim.pitch, 0);
  step(pad(), pad(-0.6, 0, 0));
  step(pad(), pad(-0.6, 0, 0));
  assert.equal(sim.spin, stick(pad(-0.6))[0]);
  step(); // release throttle
  step(); // neutral sample
  const gas = pad(0, -1, 0);
  gas.buttons[0].value = 0.5;
  step(pad(-1, 1), gas);
  assert.equal(sim.pitch, 0);
  assert.equal(sim.speed, -0.5);
  assert.equal(sim.spin, -0.5);
  step(pad(-1, 1, 0), gas);
  assert(!sim.moving);
  step(pad(-1, 1), gas);
  assert(!sim.moving);
});
