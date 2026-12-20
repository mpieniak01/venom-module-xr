import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { build } from "esbuild";

test("physical pilot: neutral, variable throttle, brake, head and link loss", async (t) => {
  const bundle = await build({
    stdin: { contents: 'export * from "./physical"; export * from "./supervisor"; export * from "./controls";', resolveDir: process.cwd() + "/web-next" },
    platform: "node", format: "esm", bundle: true, write: false,
  });
  const { physicalPilot, supervisor, superviseFrame, Simulator, SafetyGate } =
    await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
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
  assert.deepEqual(calls.slice(-2).map(c => [c.speed,c.direction]), [[20,"forward"],[40,"forward"]]);
  assert.equal(pilot.accepted,40);
  await step(1,1,0,0,0,-1);
  assert.equal(calls.at(-1).steer,-100);
  await step(1,1,0,0,0,1);
  assert.equal(calls.at(-1).steer,100);
  await step(1,1,1);
  assert.equal(pilot.accepted,0);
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
  assert.ok(calls.slice(start).every(c=>c.direction==="forward" && c.speed===20));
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
    ["TELEOP_NEUTRAL", /zatrzymanie/], ["TELEOP_RELEASE", /puść gaz/],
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
