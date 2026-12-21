// Opt-in hardware bench. The headset only sees a local fixture + fresh JPEGs.
// There is deliberately no proxy, token forwarding or real control endpoint.
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { mapping, checkFocus, controllerStatus, requireStandby, run, withHeadset } from "./quest-usb.mjs";

const host = "127.0.0.1";
const api = "http://" + host + ":8800/api/v1/rider";
const headers = { "Content-Type": "application/json" };
const options = () => ({ headers, redirect: "error", signal: AbortSignal.timeout(6000) });
async function state() {
  const r = await fetch(api + "/status?section=control", options());
  const { control, connection, telemetry } = await r.json();
  assert(
    r.ok &&
      connection.session === headers["X-Rider-Session"] &&
      connection.device_id === "rider-pi" &&
      connection.mode === "device",
  );
  const s = (control.data ?? control).safety;
  console.log("Pi", s.state, s.last_seq, s.sdk_output.linear_step, s.sdk_output.turn_step);
  assert(
    !s.stale &&
      s.state === "DISARMED" &&
      s.moving === false &&
      s.sdk_output.stopped &&
      s.sdk_output.linear_step === 0 &&
      s.sdk_output.turn_step === 0,
  );
  return { on: (telemetry.data ?? telemetry).camera.activity.on, seq: s.last_seq };
}
async function preview(enabled) {
  const r = await fetch(api + "/goal/s2_camera_preview", {
    ...options(),
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
  const body = await r.json();
  assert(r.ok && body.ok !== false && body.data?.ok !== false, "camera preview");
}

const fixture = {
  device_id: "rider-pi",
  session: "fixture",
  device_guard_version: 1,
  devices: [{ id: "rider-pi", mode: "device" }],
};
const calls = [];
function mock(c) {
  calls.push(c);
  const stop = c.action === "stop";
  return {
    confirmed: true,
    pending: false,
    ack: {
      request_id: c.request_id,
      source: c.source,
      action: c.action,
      command_generation: c.generation,
      generation: "mock",
      seq: c.seq,
      accepted: true,
      status: "executed",
      panel_id: c.panel_id,
      physical_completion: "unverified",
    },
    safety: {
      state: stop ? "DISARMED" : "ARMED",
      generation: "mock",
      execution_context: "panel",
      owner: "manual",
      arming_mode: "operator",
      can_move: !stop,
      panel_control: { holder: c.panel_id },
    },
  };
}
// The forward belongs to the Windows adb server when running under WSL.
async function clickBench(port, url, mode) {
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  const tab = tabs.find((t) => t.url === url && t.type === "page");
  if (mode === "close") {
    if (tab)
      await fetch("http://127.0.0.1:" + port + "/json/close/" + tab.id, {
        signal: AbortSignal.timeout(2000),
      });
    return;
  }
  if (!tab) throw Error("Missing isolated USB tab");
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  const timer = setTimeout(() => process.exit(1), 4500);
  let id = 0;
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      ws.onmessage = ({ data }) => {
        const r = JSON.parse(data);
        if (r.id === id) r.error ? reject(Error("CDP")) : resolve(r.result);
      };
      ws.send(JSON.stringify({ id: ++id, method, params }));
    });
  await new Promise((resolve) => {
    ws.onopen = resolve;
  });
  try {
    const r = await call("Runtime.evaluate", {
      returnByValue: true,
      expression:
        '(()=>{const b=document.querySelector("#usb-bench");if(!b||document.hidden||document.elementFromPoint(25,25)!==b)return "";return location.href})()',
    });
    if (r.result.value !== url) throw Error("Bench not visible");
    for (const type of ["mousePressed", "mouseReleased"])
      await call("Input.dispatchMouseEvent", { type, x: 25, y: 25, button: "left", clickCount: 1 });
  } finally {
    clearTimeout(timer);
    ws.close();
  }
}
function benchTab(url, mode) {
  const port = run("forward", "tcp:0", "localabstract:chrome_devtools_remote");
  try {
    execFileSync(
      process.env.ADB.endsWith(".exe") ? "node.exe" : process.execPath,
      ["-e", "(" + clickBench.toString() + ")(...process.argv.slice(1))", port, url, mode],
      { timeout: 6500, stdio: ["ignore", "ignore", "inherit"] },
    );
  } finally {
    run("forward", "--remove", "tcp:" + port);
  }
}

async function main() {
  assert(process.argv.includes("--camera-only"), "Explicit --camera-only required");
  const pc = process.argv.includes("--pc");
  const relay = !pc && process.argv.includes("--relay");
  if (!pc) requireStandby();
  const bundle = await build({
    entryPoints: ["tests/web/rider-usb-browser.js"],
    bundle: true,
    write: false,
    // Relay mode temporarily shares the production origin. Never persist fixture results there.
    define: { USB_PC: String(pc), localStorage: "undefined" },
    nodePaths: ["build/qa/node_modules"],
    plugins: [
      {
        name: "isolated-input",
        setup(b) {
          // Even if the USB mapping disappears mid-test, no real control URL exists.
          b.onLoad({ filter: /[/]rider-live\.ts$/ }, async ({ path }) => {
            const src = await readFile(path, "utf8");
            const match = 'const base = "/api/v1/rider";';
            assert.equal(src.split(match).length, 2);
            return { loader: "ts", contents: src.replace(match, 'const base = "./fixture";') };
          });
          b.onLoad({ filter: /[/]scene\.ts$/ }, async ({ path }) => {
            const src = await readFile(path, "utf8");
            const match = "hands(session.inputSources, (source) => {";
            assert.equal(src.split(match).length, 2);
            return {
              loader: "ts",
              contents: src.replace(match, "window.benchHands(session.inputSources, (source) => {"),
            };
          });
        },
      },
    ],
  });
  const cfg = await (await fetch(api + "/config", options())).json();
  assert(cfg.device_id === "rider-pi" && cfg.device_guard_version === 1 && cfg.session);
  headers["X-Rider-Device-Session"] = headers["X-Rider-Session"] = cfg.session;
  const before = await state();
  assert.equal(before.on, false, "Camera already in use");
  const key = "/" + randomUUID() + "/";
  let ready = false,
    result,
    brake = false,
    origin,
    active = false;
  const frames = new Set();
  async function route(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self'; img-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'",
    );
    if (req.headers.host !== origin.host) return res.writeHead(403).end();
    const json = (v) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(v));
    const path = req.url.replace(key + "fixture/", "/fixture/");

    if (req.method === "GET" && path === key)
      return res
        .writeHead(200, { "Content-Type": "text/html" })
        .end(
          '<body><button id="usb-bench">Rider-Pi USB · kamera na żywo · napęd symulowany<br>Start WebXR</button><script src="bench.js"></script>',
        );
    if (req.method === "GET" && path === key + "bench.js")
      return res
        .writeHead(200, { "Content-Type": "application/javascript" })
        .end(bundle.outputFiles[0].contents);
    if (req.headers.referer !== origin.origin + key) return res.writeHead(403).end();
    if (req.method === "POST") {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 4096) throw Error("body");
      }
      const item = JSON.parse(body);
      if (path === key + "event") {
        if (item.stage || item.status?.startsWith("STOP"))
          console.log(pc ? "PC fixture" : "Quest fixture", item);
        if (item.stage === "ready") ready = true;
        if (item.stage === "failed" || item.stage === "end") result = item;
        if (item.status?.includes("hamulec")) brake = true;
        return json({});
      }
      if (path === "/fixture/control" && req.headers["x-rider-device-session"] === "fixture")
        return json(mock(item));
    }
    if (req.method !== "GET") return res.writeHead(405).end();
    if (path === "/fixture/config") return json(fixture);
    if (req.headers["x-rider-device-session"] !== "fixture") return res.writeHead(403).end();
    if (["/fixture/status?section=control", "/fixture/status?section=navigation"].includes(path))
      return json({
        connection: { ...fixture, mode: "device", configured: true },
        telemetry: { camera: { activity: { on: true } } },
        control: {
          server_time: Date.now() / 1000,
          safety: {
            state: "DISARMED",
            last_seq: -1,
            generation: "mock",
            simulated: false,
            stale: false,
            hardware_ready: true,
            moving: false,
            ready: true,
            panel_control: { version: 1 },
          },
        },
        settings: {
          revision: 1,
          control_modes: {
            analog_hold_version: 1,
            in_place_turn_version: 1,
            hold_timeout_ms: 500,
            hold_renewal_ms: 150,
            request_ttl_ms: 500,
          },
        },
      });
    if (path === "/fixture/camera/raw") {
      if (!active) return res.writeHead(503).end();
      const raw = await fetch(api + "/camera/raw", options());
      if (!raw.ok) return res.writeHead(raw.status).end();
      const bytes = Buffer.from(await raw.arrayBuffer());
      for (const field of [
        "source",
        "placeholder",
        "stale",
        "camera-session",
        "sequence",
        "frame-id",
        "frame-age-ms",
        "frame-age-source",
        "transport-epoch",
        "pipeline-revision",
      ]) {
        const name = "x-rider-" + field;
        if (raw.headers.has(name)) res.setHeader(name, raw.headers.get(name));
      }
      assert.equal(raw.headers.get("content-type"), "image/jpeg");
      frames.add(raw.headers.get("x-rider-frame-id"));
      return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(bytes);
    }
    res.writeHead(404).end();
  }
  const server = createServer((req, res) =>
    route(req, res).catch((e) => {
      console.error(e.message);
      res.destroy();
    }),
  );
  await new Promise((resolve) => server.listen(0, host, resolve));
  const port = "tcp:" + server.address().port;
  origin = new URL("http://" + host + ":" + (relay ? 3300 : server.address().port));
  let mapped = false,
    owned = false,
    browser,
    page,
    interrupted = false;
  const cancel = () => {
    interrupted = true;
    process.exitCode = 1;
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  try {
    if (pc) {
      const { chromium } = await import("playwright");
      browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
      page = await browser.newPage();
      page.on("pageerror", (e) => console.error(e.message));
    } else {
      if (relay) {
        assert.equal(mapping(run("reverse", "--list")), "tcp:3300");
        run("reverse", "tcp:3300", port);
      } else run("reverse", "--no-rebind", port, port);
      mapped = true;
    }
    const wake = pc
      ? (test) => test(() => true)
      : process.argv.includes("--wake")
        ? async (test) => {
            run("shell", "input keyevent KEYCODE_WAKEUP");
            await test(() => !run("shell", "dumpsys power").includes("mWakefulness=Asleep"));
          }
        : withHeadset;
    await wake(async (mounted) => {
      if (pc) await page.goto(origin.origin + key);
      else {
        await sleep(process.argv.includes("--wake") ? 250 : 8500);
        if (!mounted()) throw Error("headset suspended");
        console.log(
          "Touch",
          controllerStatus(run("shell", "dumpsys OVRRemoteService | grep 'Paired device:' || true")),
        );
        console.log(
          run(
            "shell",
            "am start -a android.intent.action.VIEW -d '" + origin.origin + key + "' -p com.oculus.browser",
          ).replaceAll(key, "/bench/"),
        );
        await sleep(250);
      }
      for (let i = 0; i < 60 && !ready && !interrupted; i++) await sleep(250);
      assert(!interrupted && ready && (pc || checkFocus()) && mounted(), "Quest Browser not ready");
      if (!pc && process.argv.includes("--wake")) run("shell", "input keyevent KEYCODE_WAKEUP");
      if (pc) await page.click("#usb-bench");
      else benchTab(origin.origin + key, "start");
      owned = true;
      await preview(true);
      active = true;
      for (let i = 0; i < 120 && !result && !interrupted; i++) {
        await sleep(250);
        // Synchronous ADB calls would stall the JPEG server during the 300 ms deadline.
      }
      console.log({ uniqueFrames: frames.size, brake, fixtureCalls: calls.length });
      if (!pc && !result) console.log("Headset still active", mounted());
      assert.equal(result?.stage, "end");
      assert(result.frames > 30 && result.joint > 0 && result.dual > 0 && brake);
      assert(result.mock.arm === 1 && result.mock.stop === 1 && !result.mock.error);
      assert(Object.values(result.mock.hold).every((n) => n > 0) && result.mock.release >= 7);
      assert(calls.some((c) => c.mode === "hold" && c.analog.vx && c.analog.yaw));
    });
  } finally {
    active = false;
    await browser?.close().catch(() => console.warn("Chromium cleanup failed"));
    server.close();
    server.closeAllConnections();
    try {
      if (owned) await preview(false);
      const after = await state();
      assert.deepEqual(after, before);
    } finally {
      if (mapped && relay && mapping(run("reverse", "--list")) === port) {
        run("reverse", "tcp:3300", "tcp:3300");
        assert.equal(mapping(run("reverse", "--list")), "tcp:3300");
      } else if (mapped && !relay) run("reverse", "--remove", port);
      process.off("SIGTERM", cancel);
      process.off("SIGINT", cancel);
      if (mapped) benchTab(origin.origin + key, "close");
    }
  }
}
main().catch((e) => {
  console.error(e.cmd ? "ADB failed" : e);
  process.exitCode = 1;
});
