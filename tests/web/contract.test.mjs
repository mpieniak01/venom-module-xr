import test from "node:test";
import { existsSync } from "node:fs";
import { setImmediate as flush } from "node:timers/promises";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Simulator } from "../../web-next/controls.ts";

const bundle = await build({
  entryPoints: ["web-next/contract.ts"],
  bundle: true, write: false, format: "esm",
});
const { projectCommand } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);

const pad = (gas = 0, x = 0, y = 0) => ({
  axes: [0, 0, x, y],
  buttons: [{ value: gas }],
});
const hands = { left: pad(), right: pad() };

test("free training never projects a robot command", () => {
  const sim = new Simulator();
  sim.step(hands, 0.02);
  sim.step({ left: pad(0, 0, -1), right: pad(1) }, 0.02);
  assert(sim.moving);
  assert.deepEqual(projectCommand(sim), { robot: "sim", kind: "idle" });
});

for (const robot of ["loona", "rider"]) {
  test(robot + " distinguishes rest, stop, denied, approved and inconsistent input", () => {
    const sim = new Simulator();
    sim.select(robot);
    sim.step(hands, 0.02);
    assert.equal(projectCommand(sim).kind, "idle");
    sim.step({ ...hands, right: pad(1) }, 0.02);
    assert.equal(projectCommand(sim).kind, "stop");
    const drive = { left: pad(0, 0, -1), right: pad(1) };
    sim.step(drive, 0.02, undefined, false);
    assert.equal(projectCommand(sim).kind, "stop");
    sim.step(drive, 0.02);
    const move = projectCommand(sim);
    assert.equal(move.kind, "move");
    assert.equal(move.request.body.direction, "forward");
    assert.equal(move.request.path, robot === "loona" ? "/movements" : "/control");
    assert(move.display.ok);
    sim.spin = 1;
    assert.equal(projectCommand(sim).kind, robot === "rider" ? "move" : "blocked");
    sim.spin = 0;
    sim.speed = NaN;
    assert.equal(projectCommand(sim).kind, "blocked");
    sim.speed = 1;
    sim.ready = false;
    assert.equal(projectCommand(sim).kind, "blocked");
    sim.step({}, 0.02);
    const stop = projectCommand(sim);
    assert.equal(stop.kind, "stop");
    if (robot === "rider") assert.equal(stop.request.body.action, "stop");
    else assert.equal(stop.request.path, "/stop");
  });
}

test("only Loona projects head input, exclusively while neutral", () => {
  const sim = new Simulator();
  sim.select("loona");
  sim.step(hands, 0.02);
  sim.step({ ...hands, right: pad(0, 0, -1) }, 0.02);
  const pose = projectCommand(sim);
  assert.equal(pose.kind, "pose");
  assert.equal(pose.request.body.axis, "head");
  sim.select("rider");
  sim.step(hands, 0.02);
  sim.step({ ...hands, right: pad(0, 0, -1) }, 0.02);
  assert.equal(projectCommand(sim).kind, "idle");
  sim.headActive = true;
  assert.equal(projectCommand(sim).kind, "blocked");
});

const holdSource = "../venom-module-rider/web-next/lib/hold-controller.ts";
test("Rider releases the same pivot while hold ACK is stalled", {
  skip: !existsSync(holdSource) && "XR standalone without Rider",
}, async t => {
  const built = await build({
    entryPoints: [holdSource], bundle: true, write: false, format: "esm",
  });
  const { HoldController } = await import(
    "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64")
  );
  const sim = new Simulator();
  sim.select("rider");
  sim.step(hands, 0.02);
  sim.step({ ...hands, right: pad(1, 1) }, 0.02);
  const move = projectCommand(sim);
  assert.equal(move.kind, "move");
  const { direction, mode, turn_mode } = move.request.body;
  assert.equal(turn_mode, "in_place");
  const intents = [];
  const errors = [];
  const ack = Promise.withResolvers();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const controller = new HoldController({
    timing: () => ({
      click_threshold_ms: 100, hold_renewal_ms: 100, hold_timeout_ms: 400,
      request_ttl_ms: 300, supported: ["pulse", "hold", "release"],
    }),
    canMove: () => sim.moving,
    onActive() {},
    onError: error => errors.push(error),
    async send(intent) {
      intents.push(intent);
      if (intent.mode === "hold") await ack.promise;
    },
  });
  controller.start(direction, 1, turn_mode);
  t.mock.timers.tick(100);
  assert.deepEqual(intents, [{ direction, mode, turn_mode }]);
  sim.step(hands, 0.02);
  // Centering the sticks returns the preview to idle. The active
  // controller still owes Pi its matching release even before the hold ACK.
  assert.equal(projectCommand(sim).kind, "idle");
  assert.equal(sim.moving, false);
  assert.equal(sim.guard.neutral, true);
  controller.release(1);
  assert.deepEqual(intents[1], { direction, mode: "release", turn_mode });
  ack.resolve();
  await flush();
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(intents.length, 2);
  assert.deepEqual(errors, []);
});
