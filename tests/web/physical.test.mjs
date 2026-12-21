import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export * from "./physical"; export * from "./supervisor"; export * from "./controls";', resolveDir: process.cwd() + "/web-next" },
  platform: "node", format: "esm", bundle: true, write: false,
});
const { physicalPilot, supervisor, superviseFrame, Simulator, SafetyGate } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

test("physical pilot: neutral, variable throttle, brake, head and link loss", async (t) => {
  const calls = [];
  let delayMove, conflict, delayStop;
  let time = 0, headPending = false, fail = false, failure, stopOk = true;
  globalThis.document = { documentElement: { lang: "pl" } };
  t.after(() => { delete globalThis.document; });
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith("/stop")) {
      calls.push("stop");
      if (delayStop) await delayStop.promise;
      return { ok: stopOk };
    }
    const body = JSON.parse(opts.body);
    calls.push(body);
    if (failure) throw failure;
    if (body.intent === "move" && delayMove) return delayMove.promise;
    if (conflict) return { ok:false, status:409, json:async () => ({detail:conflict}) };
    return { ok: !fail, status: fail ? 409 : 200, json: async () => ({ token: "t", head_pending: headPending, state: { neutral: "ready", hold: "held", move: "moving" }[body.intent] }) };
  });
  const pilot = physicalPilot("test");
  const sim = new Simulator(new SafetyGate());
  sim.select("loona");
  sim.continuousSteering = true;
  const monitor = supervisor(pilot.exchange, () => time);
  function pad(trigger, x, y) {
    return { axes: [0,0,x,-y], buttons: [{value: trigger}] };
  }
  async function step(gas=0, drive=0, brake=0, turn=0, head=0, steer=0) {
    time += 90;
    const input = {left: pad(brake,steer,drive), right: pad(gas,turn,head)};
    sim.step(input, .09, { time, frame:time, connected:true }, monitor.permitted);
    pilot.sample(sim, input, time);
    superviseFrame(sim, monitor);
    await flush();
  }
  await step(1,1);
  assert.equal(calls.length, 0);
  await step(); await step();
  await step(.5,1); await step(1,1);
  assert.deepEqual(calls.slice(-2).map(c => [c.speed,c.direction]), [[18,"forward"],[36,"forward"]]);
  assert.equal(pilot.accepted,36);
  assert.equal(pilot.totalAccepted, 2);
  await step(1,1,0,0,0,-1);
  assert.equal(calls.at(-1).steer,-100);
  await step(1,1,0,0,0,1);
  assert.equal(calls.at(-1).steer,100);
  await step(1,1,1);
  assert.equal(pilot.accepted,0);
  assert.equal(pilot.totalAccepted, 4);
  assert.equal(calls.at(-1), "stop");
  await step(1,1);
  assert.equal(calls.at(-1), "stop");
  await step(); await step();
  headPending = true;
  await step(0,0,0,0,1);
  const target = calls.at(-1).head;
  assert.ok(target > 400);
  headPending = false;
  await step();
  assert.equal(calls.at(-1).head, target);
  await step();
  assert.equal(calls.at(-1).head, undefined);
  await step(.5,0,0,-1);
  assert.equal(calls.at(-1).direction, "left");
  await step(.5,0,0,1);
  assert.equal(calls.at(-1),"stop");
  await step(); await step();
  await step();
  // Drive and tilt while the normal watchdog is renewed, beyond the old 2s limit.
  const start = calls.length;
  for (let i=0; i<35; i++) await step(.5,1,0,0,i < 3 ? 1 : 0);
  assert.equal(calls.length-start,35);
  assert.equal(calls[start].speed,18);
  assert.ok(calls.slice(start+1).every(c=>c.direction==="forward" && c.speed===32));
  const tilted = calls.at(-1).head;
  assert.ok(tilted > target);
  // A reversal must first complete STOP, then obtain a fresh neutral grant.
  await step(.5,-1);
  assert.equal(calls.at(-1),"stop");
  conflict = "TELEOP_NEUTRAL";
  await step(.5,-1);
  assert.equal(calls.at(-1).intent,"neutral");
  assert.equal(calls.at(-1).token,"");
  assert.equal(calls.at(-1).head,undefined);
  assert.equal(pilot.error,"");
  conflict = undefined;
  await step(.5,-1);
  await step(.5,-1);
  await step(.5,-1);
  assert.equal(calls.at(-1).direction,"backward");
  assert.equal(calls.at(-1).head,tilted);
  // Losing the race with a brake cannot lock the next session or replay input.
  delayMove=Promise.withResolvers();
  await step(.5,-1);
  await step(.5,-1,1);
  assert.equal(calls.at(-1),"stop");
  delayMove.resolve({ok:false,status:409,json:async()=>({detail:"TELEOP_EXPIRED"})});
  delayMove=undefined;
  await flush();
  await step(.5,-1);
  assert.equal(calls.at(-1),"stop");
  assert.equal(pilot.error,"");
  await step(); await step();
  await step(.5,1);
  assert.equal(calls.at(-1).direction,"forward");
  // A delayed STOP must cancel the transition, even if gas remains held.
  delayStop=Promise.withResolvers();
  await step(.5,-1);
  const stopped=calls.length;
  for (let i=0;i<5;i++) await step(.5,-1);
  delayStop.resolve();
  delayStop=undefined;
  await flush();
  for (let i=0;i<4;i++) await step(.5,-1);
  assert.equal(calls.length,stopped);
  assert.equal(calls.at(-1),"stop");
  await step(); await step();
  fail = true;
  await step(.8,-1);
  assert.equal(calls.at(-1),"stop");
  assert.match(pilot.error,/HTTP 409/);
  const count = calls.length;
  await step(); await step(1,1);
  assert.equal(calls.length,count);
  for (const [code, reason] of [
    ["TELEOP_EXPIRED", /wygasły/], ["TELEOP_NOT_READY", /baterię/],
    ["TELEOP_BUSY", /zajęty/], ["TELEOP_INCOMPATIBLE_SDK", /SDK/],
    ["TELEOP_NEUTRAL", /zatrzymanie/], ["TELEOP_RELEASE", /puść spusty/],
  ]) {
    conflict = code;
    const rejected = physicalPilot("test");
    await rejected.exchange({token:"",intent:"neutral"});
    assert.match(rejected.error, reason);
    assert.equal(calls.at(-1), "stop");
  }
  conflict = "";
  failure = new DOMException("", "TimeoutError");
  const slow = physicalPilot("test");
  await slow.exchange({token:"",intent:"neutral"});
  assert.match(slow.error, /na czas/);
  assert.equal(calls.at(-1), "stop");
  failure = new TypeError("fetch failed");
  const disconnected = physicalPilot("test");
  await disconnected.exchange({token:"",intent:"neutral"});
  assert.match(disconnected.error, /niedostępny/);
  assert.equal(calls.at(-1), "stop");
  stopOk = false;
  const uncertain = physicalPilot("test");
  await uncertain.exchange({token:"",intent:"neutral"});
  assert.match(uncertain.error, /STOP niepotwierdzony/);
  assert.equal(calls.at(-1), "stop");
});

// Exercise the actual Loona adapter and supervision against an in-memory
// pilot. Like the SDK, reject changing operation or idling without STOP.
function operator(t) {
  globalThis.document = { documentElement: { lang: "pl" } };
  t.after(() => { delete globalThis.document; });
  let time = 0, active = "", delay, sequence = 0;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const call = url.endsWith("/stop") ? { intent: "stop" } : JSON.parse(opts.body);
    calls.push(call);
    if (delay?.intent === call.intent) {
      const current = delay;
      delay = undefined;
      await current.promise;
    }
    if (call.intent === "stop") {
      active = "";
      return { ok: true };
    }
    if (active && call.direction !== active)
      return { ok: false, status: 409, json: async () => ({ detail: "TELEOP_RELEASE" }) };
    if (call.intent === "move") active = call.direction;
    const state = { neutral: "ready", hold: "held", move: "moving" }[call.intent];
    return { ok: true, json: async () => ({ token: String(++sequence), state }) };
  });
  const pilot = physicalPilot("test");
  const sim = new Simulator(new SafetyGate());
  sim.select("loona");
  sim.continuousSteering = true;
  const monitor = supervisor(pilot.exchange, () => time);
  function waitFor(intent) {
    delay = { intent, ...Promise.withResolvers() };
    return delay;
  }
  async function step({ gas = 0, drive = 0, turn = 0, brake = 0, connected = true, lost = false } = {}) {
    time += 25;
    const hands = {
      left: { axes: [0, 0, 0, -drive], buttons: [{ value: brake }] },
      right: lost ? undefined : { axes: [0, 0, turn, 0], buttons: [{ value: gas }] },
    };
    sim.step(hands, .025, { time, frame: time, connected }, monitor.permitted);
    pilot.sample(sim, hands, time);
    superviseFrame(sim, monitor);
    await flush();
  }
  return { calls, pilot, step, waitFor };
}

const drive = { gas: .6, drive: 1 };
const pivot = { gas: .6, turn: 1 };
const reverse = { gas: .25, drive: -1 };

test("Loona starts from a confirmed neutral in either input order, using only live controls", async t => {
  const { calls, pilot, step, waitFor } = operator(t);
  const ready = waitFor("neutral");
  await step();
  await step({ drive: 1 });
  await step(drive);
  await step(reverse);
  assert.deepEqual(calls.map(c => c.intent), ["neutral"]);
  assert.equal(pilot.movementSent, false);
  ready.resolve();
  await flush();
  assert.equal(calls.length, 1, "an ACK cannot trigger a queued movement");
  await step(pivot);
  assert.equal(calls.at(-1).direction, "right");
  assert.equal(pilot.movementSent, true);
  await step({ turn: 1 });
  assert.equal(pilot.movementSent, true);
  await step();
  assert.equal(pilot.movementSent, false);
  assert.equal(calls.at(-1).intent, "stop");
  await step({ turn: 1 });
  assert.equal(calls.at(-1).intent, "neutral");
  await step({ turn: 1 });
  await step({ gas: 1 });
  assert.equal(calls.at(-1).intent, "hold");
  await step(drive);
  assert.equal(calls.at(-1).direction, "forward");
  assert.equal(pilot.error, "");
});

test("Loona drive, pivot, reverse and quick stick release require STOP then a fresh neutral", async t => {
  const { calls, pilot, step, waitFor } = operator(t);
  await step();
  await step(drive);
  assert.equal(calls.at(-1).direction, "forward");
  await step({ ...drive, turn: 1 });
  const first = calls.length;
  await step(pivot);
  await step(pivot);
  await step(pivot);
  await step(pivot);
  assert.deepEqual(calls.slice(first).map(c => c.intent), ["stop", "neutral", "move"]);
  assert.equal(calls.at(-1).direction, "right");
  const stop = waitFor("stop");
  await step(drive);
  await step(drive);
  assert.equal(calls.at(-1).intent, "stop");
  stop.resolve();
  await flush();
  await step(drive);
  assert.equal(calls.at(-1).intent, "neutral");
  await step(drive);
  await step(reverse);
  assert.equal(calls.at(-1).direction, "backward");
  assert.equal(calls.at(-1).speed, 5);
  const last = calls.length;
  await step();
  await step(reverse);
  await step(reverse);
  await step(reverse);
  assert.deepEqual(calls.slice(last).map(c => c.intent), ["stop", "neutral", "move"]);
  assert.equal(calls.at(-1).direction, "backward");
  assert.equal(pilot.error, "");
});

test("Loona does not resume a pivot when the revoked MOVE loses its link", async t => {
  const { calls, pilot, step, waitFor } = operator(t);
  await step();
  const moving = waitFor("move");
  await step(drive);
  await step(pivot);
  assert.equal(calls.at(-1).intent, "stop");
  moving.reject(new TypeError("disconnected"));
  await flush();
  for (let i = 0; i < 10; ++i) await step(pivot);
  assert.match(pilot.error, /niedostępny/);
  assert.deepEqual(calls.map(c => c.intent), ["neutral", "move", "stop"]);
});

for (const [name, fault] of [
  ["braking", { brake: 1 }],
  ["link loss", { connected: false }],
  ["controller loss", { lost: true }],
]) {
  test("Loona drops pending direction after " + name, async t => {
    const { calls, step, waitFor } = operator(t);
    await step();
    await step(drive);
    const neutral = waitFor("neutral");
    await step(pivot);
    await step(pivot);
    assert.equal(calls.at(-1).intent, "neutral");
    await step({ ...pivot, ...fault });
    assert.equal(calls.at(-1).intent, "stop");
    neutral.resolve();
    await flush();
    for (let i = 0; i < 10; ++i) await step(pivot);
    assert.deepEqual(calls.filter(c => c.intent === "move").map(c => c.direction), ["forward"]);
  });
}

test("Loona holds direction across boost changes and stops on stick release", async t => {
  const { calls, pilot, step } = operator(t);
  await step();
  for (const [gas, speed] of [[0, 24], [0.5, 32], [1, 40], [0, 24]]) {
    for (let i = 0; i < 10; ++i) await step({ gas, drive: 1 });
    assert.equal(calls.at(-1).speed, speed);
    assert.equal(pilot.accepted, speed);
  }
  assert(calls.slice(1).every(c => c.intent === "move" && c.direction === "forward"));
  await step({ gas: 1 });
  assert.equal(calls.at(-1).intent, "stop");
  assert.equal(pilot.accepted, 0);
});
