// Phase 5L. Only controller objects, a virtual clock and in-memory exchanges.
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { build } from "esbuild";
import { XRDevice, metaQuest3 } from "iwer";
import { hands, Simulator, SafetyGate } from "../../web-next/controls.ts";
import { createReceiver } from "../../web-next/watchdog.ts";

// Resolve the same extensionless imports as the Next.js scene.
const bundle = await build({
  stdin: { contents: 'export * from "./contract"; export * from "./supervisor";', resolveDir: process.cwd() + "/web-next" },
  platform: "node",
  format: "esm",
  bundle: true,
  write: false,
});
const { projectCommand, supervisor, superviseFrame } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

async function run(robot) {
  const { left, right } = new XRDevice(metaQuest3, { host: {} }).controllers;
  const session = new EventTarget();
  const sim = new Simulator(new SafetyGate());
  sim.select(robot);
  let time = 0,
    frame = 0,
    permitted = false;
  const receiver = createReceiver(() => time);
  const monitor = supervisor(async pulse => receiver.accept(pulse), () => time);

  async function step({
    gas = 0,
    brake = 0,
    head = 0,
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
    right.updateAxes("thumbstick", x, -head);
    left.updateButtonValue("trigger", brake);
    right.updateButtonValue("trigger", gas);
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
    const result = projectCommand(sim);
    assert.equal(result.robot, robot);
    if (result.kind === "move") assert(permitted && receiver.moving());
    await flush();
    return result;
  }

  async function repeat(input, count) {
    let last;
    for (let i = 0; i < count; i++) last = await step(input);
    return last;
  }

  function verify({ kind, request, response }, direction) {
    assert.equal(kind, direction ? "move" : "stop");
    if (robot === "loona") {
      assert.equal(request.path, direction ? "/movements" : "/stop");
      assert.equal(response.status, 202);
      assert.equal(response.operation.state, "queued");
    } else {
      assert.equal(request.path, "/control");
      assert.equal(request.body.action, kind);
      assert.equal(response.ack.action, kind);
      assert.equal(response.ack.physical_completion, "not_applicable");
      if (direction) {
        assert.equal(request.body.mode, "hold");
        if (["left", "right"].includes(direction))
          assert.equal(request.body.turn_mode, "in_place");
      }
    }
    assert.equal(request.body?.direction, direction);
  }

  try {
    assert.equal((await repeat({}, 6)).kind, "idle");
    const tilt = await step({ head: 1 });
    if (robot === "loona") {
      assert.equal(tilt.kind, "pose");
      assert.equal(tilt.request.path, "/pose");
      assert(tilt.request.body.position > 400);
    } else assert.equal(tilt.kind, "idle");

    // IWER → input map → supervisor → in-memory receiver and robot profile.
    // Once moving, varying boost must not revoke the current command.
    verify(await repeat({ y: -1 }, 6), "forward");
    assert.equal(sim.speed, 0.6);
    for (const [gas, target] of [[0.5, 0.8], [1, 1], [0, 0.6]]) {
      verify(await step({ y: -1, gas }), "forward");
      assert.equal(sim.speed, target);
      assert(monitor.permitted && receiver.moving());
    }
    verify(await step({ gas: 1 }));
    assert.equal(sim.speed, 0);
    assert(!receiver.moving());

    for (const [direction, axis, fault] of [
      ["forward", { y: -1 }, { brake: 1 }],
      ["backward", { y: 1 }, { lost: "left" }],
      ["left", { x: -1 }, { lost: "right" }],
      ["right", { x: 1 }, { connected: false }],
      ["forward", { y: -1, x: 1 }, { freeze: true }],
    ]) {
      // Stick alone must pass the same supervision and fault checks as boost.
      const command = fault.freeze ? { gas: 1, ...axis } : axis;
      assert.equal((await repeat({}, 6)).kind, "idle");
      assert.notEqual((await step(command)).kind, "move", "MOVE before grant");
      verify(await repeat(command, 4), direction);
      verify(await repeat({ ...command, ...fault }, fault.freeze ? 6 : 1));
      assert(!receiver.moving());
      for (let i = 0; i < 6; i++) {
        verify(await step(command));
        assert(!receiver.moving(), "automatic restart");
      }
    }
    console.log("5L OK", robot, "5 motion/STOP/restart-lock cycles");
  } finally {
    monitor.close();
    time = Infinity;
  }
}
for (const robot of ["loona", "rider"]) await run(robot);
