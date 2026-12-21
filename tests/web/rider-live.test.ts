import test from "node:test";
import assert from "node:assert/strict";
import { RiderLiveSession } from "../../web-next/rider-live.ts";

type Fields = Record<string, unknown>;

function fixture(previewOnly = false, directSight = false) {
  const calls: string[] = [];
  const commands: Fields[] = [];
  const config = {
    devices: [{ id: "rider-pi", mode: "device" }],
    device_id: "rider-pi", session: "device-session", device_guard_version: 1,
  };
  const initial = {
    state: "DISARMED", last_seq: -1, generation: "g1", simulated: false,
    stale: false, hardware_ready: true, moving: false, ready: true, panel_control: { version: 1 },
  };
  const modes = {
    analog_hold_version: 1, in_place_turn_version: 1,
    hold_timeout_ms: 500, hold_renewal_ms: 150, request_ttl_ms: 500,
  };
  const options = {
    losePreviewReply: false, brokenBody: false, delayedFirst: false, warmup: 0, camera: false, owner: true, pending: false, offline: false,
    conflict: "", rejectedAck: {} as Fields, brakeWait: undefined as Promise<void> | undefined,
    ack: {} as Fields, stop: true, wait: undefined as Promise<void> | undefined,
  };
  const frame: Record<string, string> = {
    "Content-Type": "image/jpeg", "X-Rider-Source": "pi-camera",
    "X-Rider-Stale": "false", "X-Rider-Placeholder": "false",
    "X-Rider-Frame-Id": "cam-2", "X-Rider-Camera-Session": "cam",
    "X-Rider-Sequence": "2", "X-Rider-Transport-Epoch": "0",
    "X-Rider-Pipeline-Revision": "13", "X-Rider-Frame-Age-Ms": "15",
    "X-Rider-Frame-Age-Source": "pi-status-anchor-plus-host-elapsed",
  };
  const transport: typeof fetch = async function (this: unknown, url, init) {
    assert.equal(this, undefined);
    const path = String(url).slice("/api/v1/rider".length);
    calls.push(path);
    if (path === "/config") {
      assert.equal(init?.method, "GET");
      return Response.json(config);
    }
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-Rider-Device-Session"), config.session);
    assert.equal(headers.get("X-Rider-Session"), config.session);
    if (path.startsWith("/status?section=")) {
      return Response.json({
        connection: { ...config, mode: "device", configured: true },
        control: { server_time: Date.now() / 1000, safety: initial },
        telemetry: { camera: { stale: !options.camera, activity: { on: options.camera, service_running: options.camera } } },
        settings: { control_modes: modes, revision: 45 },
      });
    }
    if (path === "/camera/raw") {
      if (options.warmup > 0) { options.warmup--; return new Response(null, { status: 503 }); }
      if (options.brokenBody) {
        options.brokenBody = false;
        return new Response(new ReadableStream({
          start(controller) { controller.error(new TypeError("connection interrupted")); },
        }), { headers: frame });
      }
      if (options.delayedFirst) {
        options.delayedFirst = false;
        return new Response("jpeg", { headers: { ...frame, "X-Rider-Sequence": "1",
          "X-Rider-Frame-Id": "cam-1", "X-Rider-Frame-Age-Ms": "305" } });
      }
      return new Response("jpeg", { headers: frame });
    }
    const body = JSON.parse(String(init?.body));
    if (path === "/goal/s2_camera_preview") {
      options.camera = body.enabled;
      if (body.enabled && options.losePreviewReply) throw new Error("lost preview response");
      return Response.json({ data: body });
    }
    assert.equal(path, "/control");
    commands.push(body);
    const stop = body.action === "stop";
    if (stop) assert.equal(init?.keepalive, true);
    if (body.mode === "hold") {
      if (options.offline) throw new Error("offline");
      if (options.wait) await options.wait;
      if (options.conflict) return Response.json({ detail: {
        code: options.conflict, details: { ack: {
          reason: options.conflict, status: "rejected", accepted: false, action: body.action,
          source: body.source, panel_id: body.panel_id, request_id: body.request_id,
          command_generation: body.generation, generation: body.generation, seq: body.seq,
          ...options.rejectedAck,
        } },
      } }, { status: 409 });
    }
    if (body.mode === "release" && options.brakeWait) await options.brakeWait;
    return Response.json({ data: {
      confirmed: true, pending: !stop && options.pending,
      ack: {
        request_id: body.request_id, source: body.source, action: body.action,
        command_generation: body.generation, generation: "g1", seq: body.seq,
        accepted: true, status: "executed", panel_id: body.panel_id,
        physical_completion: "unverified", ...(!stop && options.ack),
      },
      safety: {
        state: stop && options.stop ? "DISARMED" : "ARMED", generation: "g1",
        execution_context: "panel", owner: "manual", arming_mode: "operator",
        can_move: !stop, panel_control: { holder: options.owner ? body.panel_id : "other" },
      },
    } });
  };
  return {
    client: new RiderLiveSession(previewOnly, transport, directSight),
    config, calls, commands, frame, initial, modes, options,
  };
}

test("unselected, demo and unguarded APIs get only a configuration read", async () => {
  for (const change of [{ device_id: "" }, { devices: [{ id: "rider-pi", mode: "demo" }] },
    { device_id: "other", devices: [{ id: "other", mode: "device" }] }, { device_guard_version: 0 }]) {
    const { client, calls, config } = fixture();
    Object.assign(config, change);
    await assert.rejects(client.open(), /not_selected/);
    assert.deepEqual(calls, ["/config"]);
  }
});

test("preview never arms or stops another panel and closes only its own preview", async () => {
  for (const existing of [true, false]) {
    const { client, options, commands, calls } = fixture(true);
    options.camera = existing;
    await client.open();
    const first = await client.frame();
    assert.equal(first.blob.type, "image/jpeg");
    assert.equal(first.id, "cam-2");
    const repeated = await client.frame();
    assert.ok(repeated.expiresAt <= first.expiresAt);
    await assert.rejects(client.arm(), /not_ready/);
    await assert.rejects(client.drive(1, 0), /closed/);
    await client.close();
    await client.close();
    assert.equal(commands.length, 0);
    assert.equal(options.camera, existing);
    assert.equal(calls.filter(p => p === "/goal/s2_camera_preview").length, existing ? 0 : 2);
  }
});

test("lost preview reply still closes the camera without arming", async () => {
  const {client, options, calls, commands} = fixture(true);
  options.losePreviewReply = true;
  await assert.rejects(client.open(), /lost preview response/);
  assert.equal(options.camera, false);
  assert.equal(calls.filter(p => p === "/goal/s2_camera_preview").length, 2);
  assert.deepEqual(commands, []);
});

test("late preview frame can recover with a newer JPEG, never arming", async () => {
  const {client, frame, commands} = fixture();
  await client.open();
  await client.frame();
  frame["X-Rider-Frame-Age-Ms"] = "350";
  const fresh = client.frame();
  setTimeout(() => {
    frame["X-Rider-Sequence"] = "3";
    frame["X-Rider-Frame-Id"] = "cam-3";
    frame["X-Rider-Frame-Age-Ms"] = "10";
  }, 30);
  assert.equal((await fresh).id, "cam-3");
  await client.close();
  assert.deepEqual(commands, []);
});

test("cold start discards expired JPEG and requires a newer sequence without arming", async () => {
  const {client, options, commands, calls} = fixture();
  options.delayedFirst = true;
  await client.open();
  assert.equal((await client.frame()).id, "cam-2");
  assert.equal(calls.filter(path => path === "/camera/raw").length, 2);
  assert.deepEqual(commands, []);
  await client.close();
});

test("explicit arm requires a fresh frame, idle hardware and supported timing", async () => {
  for (const change of [{ state: "ARMED" }, { hardware_ready: false }, { stale: true },
    { simulated: true }, { panel_control: { version: 1, holder: "other" } },
    { ready: false }, { noFrame: true }, { badTiming: true }]) {
    const { client, initial, commands, modes } = fixture();
    await client.open();
    Object.assign(initial, change);
    if (change.badTiming) modes.request_ttl_ms = 501;
    if (!change.noFrame) await client.frame();
    await assert.rejects(client.arm(), /not_ready|unsupported|stale_frame/);
    assert.equal(commands.length, 0);
    await client.close();
  }
});

test("analog input is proportional, bounded and released with generation and sequence", async () => {
  const { client, commands, frame } = fixture();
  frame["X-Rider-Frame-Age-Source"] = "capture";
  await client.open();
  await client.frame();
  assert.equal(client.armed, false);
  assert.equal(commands.length, 0);
  await client.arm();
  assert.equal(client.armed, true);
  await client.drive(-1, 0.4);
  await client.drive(-1, 0.4);
  await client.drive(0, 0);
  await client.drive(0, -0.5);
  await client.release();
  await client.close();
  assert.equal(client.armed, false);
  assert.equal(client.accepted, 2);
  assert.deepEqual(commands.map(c => c.mode ?? c.action), [
    "arm", "hold", "release", "hold", "release", "stop",
  ]);
  assert.deepEqual(commands[1].analog, { vx: -0.25, yaw: 0.1 });
  assert.equal(commands[1].direction, "backward");
  assert.equal(commands[2].analog, undefined);
  assert.equal(commands[3].direction, "left");
  assert.equal(commands[3].turn_mode, "in_place");
  for (const [i, command] of commands.slice(0, -1).entries()) {
    assert.equal(command.generation, "g1");
    assert.equal(command.seq, i + 1);
    assert.equal(command.ttl_ms, 500);
    assert.equal(command.settings_revision, 45);
    assert.equal(command.panel_id, commands[0].panel_id);
  }
});

test("stale, invalid, regressing and replaced camera sources stop without rearming", async () => {
  for (const changes of [
    { "X-Rider-Frame-Age-Ms": "300" }, { "X-Rider-Frame-Age-Ms": "" },
    { "X-Rider-Frame-Age-Source": "relay" }, { "X-Rider-Stale": "true" },
    { "X-Rider-Camera-Session": "" }, { "X-Rider-Placeholder": "true" }, { "X-Rider-Source": "demo" },
    { "X-Rider-Sequence": "1", "X-Rider-Frame-Id": "cam-1" },
    { "X-Rider-Pipeline-Revision": "14" }, { "X-Rider-Transport-Epoch": "1" },
  ]) {
    const { client, commands, frame } = fixture();
    await client.open();
    await client.frame();
    await client.arm();
    Object.assign(frame, changes);
    await assert.rejects(client.frame(), /stale_frame/);
    await assert.rejects(client.arm(), /not_ready/);
    await client.close();
    assert.deepEqual(commands.map(c => c.action), ["arm", "stop"]);
  }
});

test("an ambiguous ACK, communication loss or foreign owner ends authority", async () => {
  for (const change of [{ owner: false }, { pending: true }, { offline: true },
    { ack: { seq: 100 } }, { ack: { request_id: "wrong" } },
    { ack: { physical_completion: "not_applicable" } }, { ack: { generation: "g2" } }]) {
    const { client, options, commands } = fixture();
    await client.open();
    await client.frame();
    await client.arm();
    Object.assign(options, change);
    await assert.rejects(client.drive(1, 0), /unconfirmed|ownership|offline/);
    await assert.rejects(client.drive(1, 0), /closed/);
    await client.close();
    assert.equal(client.accepted, 0);
    assert.deepEqual(commands.map(c => c.action), ["arm", "move", "stop"]);
  }
});

test("late hold confirmation does not carry over after braking", async () => {
  const { client, options } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  let resume!: () => void;
  options.wait = new Promise(resolve => { resume = resolve; });
  const first = client.drive(1, 0);
  assert.equal(client.holdConfirmed, false);
  await client.release();
  resume();
  await first;
  assert.equal(client.accepted, 1);
  assert.equal(client.holdConfirmed, false);
  const second = client.drive(-1, 0);
  assert.equal(client.holdConfirmed, false);
  await second;
  assert.equal(client.holdConfirmed, true);
  await client.release();
  assert.equal(client.holdConfirmed, false);
  await client.close();
});

test("a confirmed brake supersedes only its stale hold in either reply order", async () => {
  for (const brakeFirst of [true, false]) {
    const { client, commands, options } = fixture();
    await client.open();
    await client.frame();
    await client.arm();
    const hold = Promise.withResolvers<void>(), brake = Promise.withResolvers<void>();
    options.wait = hold.promise;
    options.brakeWait = brake.promise;
    options.conflict = "stale_sequence";
    const driving = client.drive(1, 0);
    const braking = client.release();
    assert.deepEqual(commands.map(c => c.mode || c.action), ["arm", "hold", "release"]);
    if (brakeFirst) {
      brake.resolve();
      await braking;
      hold.resolve();
    } else {
      hold.resolve();
      await new Promise(resolve => setTimeout(resolve, 5));
      await client.drive(-1, 0);
      assert.equal(commands.length, 3);
      brake.resolve();
    }
    await Promise.all([braking, driving]);
    assert.equal(client.report.release, 1);
    assert.equal(client.accepted, 0);
    assert.equal(client.holdConfirmed, false);
    assert.equal(client.armed, true);
    assert.equal(commands.length, 3);
    options.conflict = "";
    await client.drive(-1, 0);
    assert.equal(client.report.hold.backward, 1);
    await client.close();
  }
});

test("unrelated conflicts, unmatched stale replies and failed brakes stop the session", async () => {
  for (const variant of ["other", "unmatched", "noBrake", "lostOwner"]) {
    const { client, commands, options } = fixture();
    await client.open();
    await client.frame();
    await client.arm();
    options.conflict = variant === "other" ? "stale_device_session" : "stale_sequence";
    if (variant === "unmatched") options.rejectedAck = { request_id: "other" };
    if (variant === "lostOwner") options.owner = false;
    const driving = client.drive(1, 0);
    const braking = variant === "noBrake" ? Promise.resolve() : client.release();
    const results = await Promise.allSettled([driving, braking]);
    assert.equal(results[0].status, "rejected");
    assert.equal(client.armed, false);
    assert.equal(commands.filter(c => c.action === "stop").length, 1);
    assert.equal(client.accepted, 0);
    await client.close();
  }
});

test("STOP bypasses an outstanding hold and reports missing disarm evidence", async () => {
  const { client, options, commands } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  let resume!: () => void;
  options.wait = new Promise(resolve => { resume = resolve; });
  options.stop = false;
  const sending = client.drive(1, 0);
  await assert.rejects(client.close(), /stop_unconfirmed/);
  assert.deepEqual(commands.map(c => c.action), ["arm", "move", "stop"]);
  assert.equal(options.camera, false);
  resume();
  await sending;
  assert.equal(client.armed, false);
});

test("initial 503 can warm up unarmed, a later 503 stops without retry", async () => {
  const { client, calls, options, commands } = fixture();
  await client.open();
  options.warmup = 1;
  await client.frame();
  assert.equal(commands.length, 0);
  await client.arm();
  options.warmup = 1;
  await assert.rejects(client.frame(), /http_503/);
  assert.equal(calls.filter(p => p === "/camera/raw").length, 3);
  assert.deepEqual(commands.map(c => c.action), ["arm", "stop"]);
  await client.close();
});

test("reports only confirmed actions, isolates snapshots and excludes operator credentials", async () => {
  const { client, commands, config } = fixture();
  await client.open();
  await client.frame();
  const before = client.report;
  assert.equal(before.state, "preview");
  await client.arm();
  assert.equal(client.report.state, "armed");
  assert.equal(client.report.arm, 1);
  for (const [x, yaw] of [[1, 0], [-1, 0.1], [0, -0.5], [0, 0.5]]) {
    await client.drive(x, yaw);
    await client.release();
  }
  await client.close();
  await client.close();
  const uuid = String(commands[0].panel_id);
  const summary = client.report;
  assert.deepEqual(summary, {
    panel: uuid.slice(0, 8), state: "stopped", arm: 1,
    hold: { forward: 1, backward: 1, left: 1, right: 1 }, release: 4, stop: 1, error: "",
  });
  assert.equal(before.hold.forward, 0);
  summary.hold.left = 100;
  assert.equal(client.report.hold.left, 1);
  for (const value of [uuid, config.session, commands[0].request_id]) {
    assert.ok(!JSON.stringify(client.report).includes(String(value)));
  }
});

test("sampled analog changes use fresh input, with no replay under backpressure", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { client, options, commands, frame } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  let resolve!: () => void;
  options.wait = new Promise(done => { resolve = done; });
  const first = client.drive(1, 0);
  for (now = 10; now <= 220; now += 10) await client.drive(0.5, 0.5);
  resolve();
  await first;
  assert.equal(commands.length, 2);
  assert.equal(client.holdConfirmed, true);
  frame["X-Rider-Sequence"] = "3";
  frame["X-Rider-Frame-Id"] = "cam-3";
  await client.frame();
  const reverse = client.drive(-0.2, 0.8);
  assert.equal(client.holdConfirmed, false);
  await reverse;
  assert.equal(client.holdConfirmed, true);
  assert.deepEqual(commands[2].analog, { vx: -0.05, yaw: 0.2 });
  now += 50;
  await client.drive(0, 1);
  assert.equal(client.holdConfirmed, false);
  assert.equal(commands.length, 3);
  now += 100;
  await client.drive(0, 1);
  assert.equal(client.holdConfirmed, true);
  assert.deepEqual(commands[3].analog, { vx: 0, yaw: 0.25 });
  await client.close();
  assert.deepEqual(client.report.hold, { forward: 1, backward: 1, left: 0, right: 1 });
});

test("a missing XR loop issues STOP without waiting for a delayed hold or replaying it", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, options, commands } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  let resolve!: () => void;
  options.wait = new Promise(done => { resolve = done; });
  const first = client.drive(1, 0);
  now = 201;
  t.mock.timers.tick(now);
  assert.equal(client.armed, false);
  assert.deepEqual(commands.map(c => c.mode ?? c.action), ["arm", "hold", "stop"]);
  await client.close();
  resolve();
  await first;
  assert.equal(client.report.stop, 1);
  assert.equal(client.report.error, "stale_input");
  assert.equal(client.report.state, "error");
  assert.equal(client.accepted, 0);
  await assert.rejects(client.drive(1, 0), /closed/);
});

test("an expired ACK is not evidence even if the browser resumed before its timers", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { client, options } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  let resolve!: () => void;
  options.wait = new Promise(done => { resolve = done; });
  const hold = client.drive(1, 0);
  now = 500;
  resolve();
  await assert.rejects(hold, /stale_ack/);
  await client.close();
  assert.equal(client.report.error, "stale_ack");
  assert.equal(client.report.stop, 1);
  assert.equal(client.accepted, 0);
});

test("unconfirmed STOP outranks the prior failure and cannot increment the STOP count", async () => {
  const { client, options } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  options.offline = true;
  options.stop = false;
  await assert.rejects(client.drive(1, 0), /stop_unconfirmed/);
  await assert.rejects(client.close(), /stop_unconfirmed/);
  assert.equal(client.report.state, "error");
  assert.equal(client.report.error, "stop_unconfirmed");
  assert.equal(client.report.stop, 0);
  assert.equal(client.accepted, 0);
});

test("continuous steering samples the current axes once per Pi renewal, never from timers", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, commands, frame } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  // 100 Hz input, 10 Hz camera and the device's 150 ms renewal interval.
  for (let tick = 0; tick < 300; tick++) {
    now = tick * 10;
    t.mock.timers.tick(tick ? 10 : 0);
    if (tick % 10 === 0) {
      frame["X-Rider-Sequence"] = String(3 + tick / 10);
      frame["X-Rider-Frame-Id"] = "cam-" + frame["X-Rider-Sequence"];
      await client.frame();
    }
    await client.drive(tick / 300 + 0.001, Math.cos(tick / 30));
    assert.equal(client.accepted, Math.floor(tick / 15) + 1);
  }
  await client.release();
  now += 1000;
  t.mock.timers.tick(1000);
  assert.equal(client.armed, true);
  assert.equal(client.accepted, 20);
  assert.equal(client.report.release, 1);
  assert.equal(client.report.stop, 0);
  for (const [index, command] of commands.filter(c => c.mode === "hold").entries()) {
    const tick = index * 15;
    assert.deepEqual(command.analog, {
      vx: (tick / 300 + 0.001) * 0.25, yaw: Math.cos(tick / 30) * 0.25,
    });
  }
  await client.close();
  assert.equal(client.report.stop, 1);
});

test("direct view renews from fresh input alone, a lost input still stops", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, commands } = fixture(false, true);
  await client.open();
  await client.frame();
  await client.arm();
  for (let i = 0; i <= 30; i++) {
    now = i * 50;
    t.mock.timers.tick(i ? 50 : 0);
    await client.drive(1, 0);
  }
  assert.equal(client.accepted, 11);
  now += 201;
  t.mock.timers.tick(201);
  await client.close();
  assert.equal(client.failure, "stale_input");
  assert.equal(commands.at(-1)?.action, "stop");
});

test("an interrupted camera body retries only the JPEG during a hold", async () => {
  for (const direct of [false, true]) {
    const { client, commands, options, frame } = fixture(false, direct);
    await client.open();
    await client.frame();
    await client.arm();
    await client.drive(1, 0);
    options.brokenBody = true;
    frame["X-Rider-Sequence"] = "3";
    frame["X-Rider-Frame-Id"] = "cam-3";
    assert.equal((await client.frame()).id, "cam-3");
    assert.equal(commands.length, 2);
    assert.equal(client.armed, true);
    await client.close();
  }
});

test("camera retry after release preserves the panel without replaying motion", async () => {
  const { client, commands, options, frame } = fixture();
  await client.open();
  await client.frame();
  await client.arm();
  await client.drive(1, 0);
  await client.release();
  options.warmup = 1;
  frame["X-Rider-Sequence"] = "3";
  frame["X-Rider-Frame-Id"] = "cam-3";
  await client.frame();
  assert.equal(client.armed, true);
  assert.equal(commands.at(-1)?.mode, "release");
  await client.close();
});

test("direct sight never ignores a different camera owner or a lost control link", async () => {
  for (const changeOwner of [true, false]) {
    const { client, options, frame } = fixture(false, true);
    await client.open();
    await client.frame();
    await client.arm();
    if (changeOwner) {
      frame["X-Rider-Transport-Epoch"] = "1";
      await assert.rejects(client.frame(), /stale_frame/);
    } else {
      options.offline = true;
      await assert.rejects(client.drive(1, 0));
    }
    await client.close();
    assert.equal(client.report.stop, 1);
  }
});
