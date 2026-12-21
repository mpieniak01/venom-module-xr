import test from "node:test";
import assert from "node:assert/strict";
import { RiderDemoSession } from "../../web-next/rider-demo.ts";

type Fields = Record<string, unknown>;

function demo() {
  const calls: string[] = [];
  const commands: Fields[] = [];
  const config = {
    devices: [{ id: "sim", mode: "demo" }],
    device_id: "sim", session: "demo-session", demo_guard_version: 1,
  };
  const modes = {
    analog_hold_version: 1, in_place_turn_version: 1,
    hold_timeout_ms: 500, hold_renewal_ms: 150, request_ttl_ms: 500,
  };
  const initial = {
    state: "DISARMED", last_seq: -1, generation: "initial",
    stale: false, ready: true, panel_control: { version: 1 },
  };
  const options = {
    camera: false, id: "123", source: "demo", stale: false,
    age: 0, ack: true, network: true,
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
    assert.equal(headers.get("X-Rider-Demo-Session"), config.session);
    assert.equal(headers.get("X-Rider-Session"), config.session);
    if (path === "/status?section=control") {
      return Response.json({
        connection: { ...config, mode: "demo", configured: true },
        control: { data: { server_time: Date.now() / 1000, safety: initial } },
        telemetry: { data: { camera: { activity: { on: options.camera } } } },
        settings: { data: { control_modes: modes, revision: 3 } },
      });
    }
    if (path === "/camera/raw") {
      return new Response("png", { headers: {
        "Content-Type": "image/png", "X-Rider-Source": options.source,
        "X-Rider-Frame-Id": options.id, "X-Rider-Stale": String(options.stale),
        "X-Rider-Observed-At": String((Date.now() - options.age) / 1000),
      } });
    }
    const body = JSON.parse(String(init?.body));
    if (path === "/goal/s2_camera_preview") {
      options.camera = body.enabled;
      return Response.json({ data: body });
    }
    assert.equal(path, "/control");
    commands.push(body);
    if (body.mode === "hold" && !options.network) throw new Error("offline");
    const stop = body.action === "stop";
    return Response.json({ data: {
      confirmed: true, pending: false,
      ack: {
        request_id: stop || options.ack ? body.request_id : "wrong",
        action: body.action, command_generation: body.generation,
        generation: "armed", accepted: true, status: "executed",
        physical_completion: "not_applicable",
      },
      safety: {
        state: stop ? "DISARMED" : "ARMED", generation: "armed",
        owner: "manual", panel_control: { holder: body.panel_id },
      },
    } });
  };
  return { client: new RiderDemoSession(transport), config, modes, initial, calls, commands, options };
}

test("unselected, hardware and unguarded APIs get only a config read", async () => {
  for (const change of [{ device_id: "" }, { devices: [{ id: "sim", mode: "device" }] },
    { demo_guard_version: 0 }]) {
    const { client, config, calls } = demo();
    Object.assign(config, change);
    await assert.rejects(client.open(), /not_selected/);
    await client.close();
    assert.deepEqual(calls, ["/config"]);
  }
});

test("incompatible or occupied DemoPi must not claim ARM, camera or STOP", async () => {
  for (const occupied of [true, false]) {
    const { client, modes, initial, calls } = demo();
    if (occupied) initial.state = "ARMED";
    else modes.analog_hold_version = 0;
    await assert.rejects(client.open(), /not_ready|unsupported/);
    assert.deepEqual(calls, ["/config", "/status?section=control"]);
  }
});

test("manual ACK, analog hold, release, ownership and terminal STOP", async () => {
  const { client, commands, options } = demo();
  await client.open();
  const { blob, id } = await client.frame();
  assert.equal(blob.type, "image/png");
  assert.equal(id, "123");
  await client.drive(-0.5, 0.3);
  await client.drive(-0.4, 0.3);
  await client.drive(0, 0);
  await client.drive(0, -0.75);
  await client.release();
  await client.stop();
  await client.close();
  await client.close();
  assert.equal(options.camera, false);
  assert.deepEqual(commands.map(c => c.mode ?? c.action), [
    "arm", "hold", "release", "hold", "release", "stop",
  ]);
  assert.deepEqual(commands[1].analog, { vx: -0.5, yaw: 0.3 });
  assert.equal(commands[1].direction, "backward");
  assert.equal(commands[2].analog, undefined);
  assert.equal(commands[3].direction, "left");
  assert.equal(commands[4].turn_mode, "in_place");
  for (const [index, command] of commands.slice(0, -1).entries()) {
    assert.equal(command.generation, index ? "armed" : "initial");
    assert.equal(command.seq, index + 1);
    assert.equal(command.ttl_ms, 500);
    assert.equal(command.settings_revision, 3);
    assert.equal(command.panel_id, commands[0].panel_id);
  }
  await assert.rejects(client.drive(1, 0), /closed/);
});

test("duplicate, stale, old or non-demo frames stop once and preserve an existing camera", async () => {
  for (const failure of [{ id: "123" }, { id: "124", stale: true },
    { id: "124", age: 800 }, { id: "124", source: "other" }]) {
    const { client, commands, options } = demo();
    options.camera = true;
    await client.open();
    await client.frame();
    await client.drive(0.5, 0);
    Object.assign(options, failure);
    await assert.rejects(client.frame(), /stale_frame/);
    await client.close();
    assert.equal(options.camera, true);
    assert.deepEqual(commands.map(c => c.action), ["arm", "move", "stop"]);
  }
});

test("stale input, outage and wrong ACK never renew a hold or replay after recovery", async () => {
  for (const fault of ["no_frame", "invalid", "network", "ack"]) {
    const { client, commands, options } = demo();
    await client.open();
    if (fault !== "no_frame") await client.frame();
    options.network = fault !== "network";
    options.ack = fault !== "ack";
    await assert.rejects(client.drive(fault === "invalid" ? NaN : 1, 0),
      /stale_input|offline|unconfirmed/);
    options.network = options.ack = true;
    await assert.rejects(client.drive(0.5, 0), /closed/);
    await client.close();
    assert.equal(commands.at(-1)?.action, "stop");
    assert.equal(commands.filter(c => c.mode === "hold").length,
      ["network", "ack"].includes(fault) ? 1 : 0);
  }
});

test("closing during discovery cannot arm a delayed simulator", async () => {
  const { client, calls } = demo();
  const opening = client.open();
  await client.close();
  await assert.rejects(opening, /not_selected|closed/);
  assert.deepEqual(calls, ["/config"]);
});

test("only current input can renew, a missed hold deadline requires a new session", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const { client, commands, options } = demo();
  await client.open();
  await client.frame();
  await client.drive(0.25, 0);
  now = 149;
  await client.drive(0.4, 0);
  now = 150;
  await client.drive(0.6, -0.5);
  assert.deepEqual(commands.filter(c => c.mode === "hold").map(c => c.analog), [
    { vx: 0.25, yaw: 0 },
    { vx: 0.6, yaw: -0.5 },
  ]);
  now += 500;
  options.id = "124";
  options.age = -now;
  await client.frame();
  await assert.rejects(client.drive(0.7, 0), /stale_input/);
  assert.equal(commands.at(-1)?.action, "stop");
  await client.close();
});
