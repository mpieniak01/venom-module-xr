// Phase 5C. Only controller objects, a virtual clock and in-memory exchanges.
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { build } from "esbuild";
import { XRDevice, metaQuest3 } from "iwer";
import { hands, Simulator, SafetyGate } from "../../web-next/controls.ts";
import { loonaExchange } from "../../web-next/loona-fixture.ts";
import { ResumeProbe } from "../../web-next/resume.ts";
import { createReceiver, leaseMs } from "../../web-next/watchdog.ts";

// Resolve the same extensionless imports as the Next.js scene.
const bundle = await build({
  entryPoints: ["web-next/supervisor.ts"],
  platform: "node",
  format: "esm",
  bundle: true,
  write: false,
});
const { supervisor, superviseFrame } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

const forward = { gas: 1, y: -1 };
const rightTurn = { gas: 1, x: 1 };
const cases = {
  brake: { brake: 1 },
  button: { b: 1 },
  release: { gas: 0 },
  left: { lost: "left" },
  right: { lost: "right" },
  disconnected: { connected: false },
  frozen: { freeze: true },
  suspended: { ms: 500 },
  lostReply: { fault: "reject" },
  hungReply: { fault: "delay" },
  brakeDuringMove: { fault: "delay", interrupt: true },
};

async function run(name, fault) {
  const { left, right } = new XRDevice(metaQuest3, { host: {} }).controllers;
  const session = new EventTarget();
  const sim = new Simulator(new SafetyGate());
  sim.select("loona");
  let time = 0,
    frame = 0,
    permitted = false,
    previous = false;
  const receiver = createReceiver(() => time);
  let failure, delayed;
  const requests = [];
  const monitor = supervisor(
    async (pulse) => {
      const reply = receiver.accept(pulse);
      if (failure && pulse.intent === "move") {
        const mode = failure;
        failure = undefined;
        if (mode === "reject") throw new Error("lost ACK");
        return new Promise((resolve) => {
          delayed = () => resolve(reply);
        });
      }
      return reply;
    },
    () => time,
  );

  async function step({
    gas = 0,
    brake = 0,
    b = 0,
    x = 0,
    y = 0,
    lost,
    ms = 50,
    connected = true,
    freeze = false,
  }) {
    time += ms;
    if (!freeze) frame++;
    left.updateAxes("thumbstick", 0, y);
    right.updateAxes("thumbstick", x, 0);
    left.updateButtonValue("trigger", brake);
    right.updateButtonValue("trigger", gas);
    right.updateButtonValue("b-button", b);
    for (const controller of [left, right])
      controller.onFrameStart({ session });
    const input = hands(
      [left.inputSource, right.inputSource],
      (src) => src.handedness !== lost,
    );
    sim.step(
      input,
      ms / 1000,
      { time, frame, connected },
      permitted && monitor.permitted,
    );
    ({ permitted } = superviseFrame(sim, monitor));
    if (previous !== sim.moving) {
      const result = loonaExchange({
        speed: sim.speed,
        spin: sim.spin,
        pitch: sim.pitch,
        moving: sim.moving,
        stop: !sim.moving,
      });
      assert(result.ok, name);
      requests.push({ ...result.request, at: time });
      previous = sim.moving;
    }
    await flush();
  }
  async function repeat(input, count) {
    for (let i = 0; i < count; i++) await step(input);
  }
  try {
    await repeat({}, 5);
    await repeat(forward, 5);
    assert(sim.moving && receiver.moving(), name);
    failure = fault.fault;
    const start = time;
    if (failure) {
      await repeat(forward, 2);
      assert(!failure, name);
      if (fault.interrupt) {
        await step({ ...forward, brake: 1 });
        delayed();
        await flush();
        assert(!monitor.permitted && !receiver.moving(), name);
      } else {
        await repeat(forward, leaseMs / 50);
        const stopAt = requests[1]?.at;
        assert(stopAt - start <= leaseMs, name + " exceeded lease");
      }
    } else {
      await repeat({ ...forward, ...fault }, fault.freeze ? 6 : 1);
    }
    assert(
      !sim.moving && !receiver.moving(),
      name + " STOP at " + (time - start),
    );
    assert(!monitor.permitted, name);
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/movements", "/stop"],
      name,
    );
    assert.equal(requests[0].body.direction, "forward");
    if (name === "release") {
      // A regular throttle release is not a fault. Changing direction at
      // zero throttle keeps the wheels stopped and needs no re-centering.
      await repeat({ y: -1 }, 6);
      await repeat({ x: 1 }, 6);
    } else {
      // Continued gas, even after tracking/feed returns.
      for (let i = 0; i < 10; i++) {
        await step(forward);
        assert(!receiver.moving() && !sim.moving, name);
      }
      await repeat({ y: -1 }, 3); // release without centering
      await repeat(forward, 5);
      await repeat({}, 6);
    }
    assert.equal(requests.length, 2, name);
    assert(sim.guard.neutral && !receiver.moving(), name);
    await repeat(rightTurn, 4);
    assert(sim.moving && receiver.moving(), name + " rearm");
    if (delayed && !fault.interrupt) {
      delayed();
      await flush();
      assert(
        monitor.permitted && receiver.moving(),
        "late ACK damaged the new grant",
      );
    }
    await step({ brake: 1 });
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/movements", "/stop", "/movements", "/stop"],
      name,
    );
    assert.equal(requests[2].body.direction, "right");
    assert(!receiver.moving(), name);
    return requests;
  } finally {
    monitor.close();
    time = Infinity;
  }
}

async function closeDuringMove() {
  let time = 0;
  const receiver = createReceiver(() => time);
  const pulses = [];
  let release;
  const monitor = supervisor(
    async (pulse) => {
      pulses.push(pulse.intent);
      const reply = receiver.accept(pulse);
      if (pulse.intent === "move" && monitor.permitted)
        await new Promise((resolve) => {
          release = resolve;
        });
      return reply;
    },
    () => time,
  );
  try {
    for (const intent of ["neutral", "neutral", "neutral", "move", "move"]) {
      monitor.tick(intent);
      await flush();
      time += 80;
    }
    assert(monitor.permitted);
    monitor.close();
    assert(!monitor.permitted);
    release();
    await flush();
    const count = pulses.length;
    assert.deepEqual(monitor.tick("neutral"), { ready: false, moving: false });
    assert.equal(pulses.length, count);
    assert(!receiver.moving());
  } finally {
    time = Infinity;
  }
}

async function recoverFromHungNeutral() {
  let time = 0;
  let rejectOld;
  const receiver = createReceiver(() => time);
  const monitor = supervisor(
    async (pulse) => {
      if (!rejectOld)
        return new Promise((_, reject) => {
          rejectOld = reject;
        });
      return receiver.accept(pulse);
    },
    () => time,
  );
  try {
    monitor.tick("neutral");
    time = leaseMs;
    for (const intent of ["neutral", "neutral", "neutral", "move"]) {
      monitor.tick(intent);
      await flush();
      time += 80;
    }
    assert(monitor.permitted && receiver.moving());
    rejectOld(new Error("late rejection"));
    await flush();
    assert(monitor.permitted && receiver.moving());
  } finally {
    monitor.close();
    time = Infinity;
  }
}

// Exercise the real supervisor with a delayed renewal and a monotonic clock.
// A second MOVE must still be confirmed before the FIRST grant expires.
async function resumeDeadline(delay) {
  let time = 0, release;
  const receiver = createReceiver(() => time);
  const timing = new ResumeProbe();
  const monitor = supervisor(async (pulse) => {
    const reply = receiver.accept(pulse);
    if (pulse.intent === "move" && monitor.permitted)
      await new Promise(resolve => { release = resolve; });
    return reply;
  }, () => time, timing);
  try {
    timing.resume(time);
    for (const intent of ["neutral", "neutral", "neutral", "move", "move"]) {
      timing.sample(time, time);
      monitor.tick(intent);
      await flush();
      time += 80;
    }
    assert(monitor.permitted);
    time = 320 + delay;
    timing.sample(time, time);
    const expired = 160 + delay >= leaseMs;
    assert.equal(monitor.tick("move").moving, !expired);
    release();
    await flush();
    assert.equal(monitor.permitted, !expired);
    assert.equal(timing.snapshot().expired, Number(expired));
    if (expired) {
      const [event] = timing.snapshot().events;
      assert.equal(event.age, 160 + delay);
      assert.equal(event.gap, 160);
      assert.equal(event.wait, delay);
      assert.equal(monitor.tick("move").moving, false);
    }
  } finally {
    monitor.close();
    time = Infinity;
  }
}
await resumeDeadline(leaseMs - 161);
await resumeDeadline(leaseMs - 160);
await recoverFromHungNeutral();
await closeDuringMove();
const traces = {};
for (const [name, fault] of Object.entries(cases))
  traces[name] = await run(name, fault);
console.log(
  process.argv.includes("--json")
    ? JSON.stringify(traces)
    : "XR 5C OK: hungNeutral, close, " + Object.keys(traces).join(", "),
);
