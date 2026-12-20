// Phase 5F. A single real-time Quest session without HTTP or hardware. Optional in-page WebRTC loopback.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import { valid } from "../../web-next/records.mjs";
import { createReceiver, leaseMs } from "../../web-next/watchdog.ts";

const loopback = process.argv.includes("--webrtc");
const extended = process.argv.includes("--extended");
const durationMs = extended ? 300_000 : 120_000;
const bundle = await build({
  stdin: {
    contents: `
      import {XRDevice, metaQuest3} from "iwer";
      import {enter} from "./web-next/scene";
      const device = new XRDevice(metaQuest3);
      device.installRuntime({forceInstall:true});
      const {left,right} = device.controllers;
      const faults = new Set();
      window.samples = [];
      window.sticks = (gas, axes) => {
        right.updateButtonValue("trigger",gas);
        left.updateAxes("thumbstick",0,-axes);
        right.updateAxes("thumbstick",axes,0);
      };
      window.fault = (name, active) => {
        if (name === "freeze") {
          if (active) faults.add("Digit1");
          else faults.delete("Digit1");
        } else {
          for (const side of ["left","right"])
            if (name === side || name === "both")
              device.controllers[side].connected = !active;
          if (!active) window.sticks(1,1);
        }
      };
      document.querySelector("button").onclick = async () => {
        const session = await navigator.xr.requestSession("immersive-vr");
        window.exit = () => session.end();
        await enter(session, document.createElement("video"), () => false,
          () => {}, () => {}, async sample => window.samples.push(structuredClone(sample)),
          true, undefined, {
            robot:"sim", offline:true, exchange:window.exchange, faults,
            report: status => window.statusXR = status,
            stats() {}, select() {}, detail() {}
          });
      };
    `,
    resolveDir: process.cwd(),
  },
  // Keep the course, frame markers, decoder and browser presentation callbacks.
  // Replace only the peer transport with the same canvas track, avoiding ICE.
  plugins: loopback
    ? []
    : [
        {
          name: "no-ice",
          setup(builder) {
            builder.onResolve({ filter: /^\.\/local-rtc$/ }, () => ({
              path: "direct",
              namespace: "fixture",
            }));
            builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
              resolveDir: process.cwd(),
              contents: `
            export { frameTiming } from "./web-next/local-rtc.ts";
            export function localRTC(track,video) {
              video.srcObject = new MediaStream([track]);
              void video.play();
              return {
                get connected() { return !video.paused && track.readyState === "live"; },
                setPaused() {},
                close() { video.srcObject = null; }
              };
            }
          `,
            }));
          },
        },
      ],
  nodePaths: ["build/qa/node_modules"],
  bundle: true,
  write: false,
  minify: true,
});

const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
});
try {
  const page = await browser.newPage({
    // Browser offline mode also disables local ICE. HTTP and WebSockets stay blocked below.
    offline: !loopback,
    serviceWorkers: "block",
    viewport: { width: 800, height: 500 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const origin = "https://quest.invalid/xr";
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.isNavigationRequest() && req.url() === origin)
      return route.fulfill({
        contentType: "text/html",
        body: "<button>Start</button>",
      });
    errors.push(req.url());
    return route.abort();
  });
  await page.routeWebSocket("**/*", (ws) => {
    errors.push(ws.url());
    return ws.close();
  });
  const receiver = createReceiver();
  let disconnected = false,
    dropped = 0,
    grants = 0,
    lastGrant = 0;
  await page.exposeFunction("exchange", (pulse) => {
    if (disconnected) {
      dropped++;
      throw new Error("offline");
    }
    const reply = receiver.accept(pulse);
    if (reply.state === "moving") {
      lastGrant = performance.now();
      grants++;
    }
    return reply;
  });
  await page.goto(origin);
  if (!loopback)
    await page.evaluate(() => {
      window.RTCPeerConnection = undefined;
    });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  page.setDefaultTimeout(6000);
  await page.getByRole("button").click();
  const gate = async (label) => {
    try {
      await page.waitForFunction((text) => window.statusXR === text, label);
    } catch (error) {
      console.error({
        expected: label,
        actual: await page.evaluate(() => window.statusXR),
        errors,
      });
      throw error;
    }
  };
  const drive = async () => {
    await page.evaluate(() => window.sticks(0, 0));
    await gate("Gotowy · prawy spust to gaz");
    assert(!receiver.moving());
    await page.evaluate(() => window.sticks(1, 1));
    await gate("Ruch wirtualny");
    assert(receiver.moving());
  };
  const locked = "STOP · puść gaz i wycentruj drążki";
  const stops = { freeze: [], offline: [], left: [], right: [], both: [] };
  const expiry = [];
  await drive();
  const started = performance.now();
  let rounds = 0,
    priorDual = 0;
  do {
    for (const kind of Object.keys(stops)) {
      // The receiver must have fresh grants throughout the drive segment.
      const initialGrants = grants;
      await sleep(1800);
      assert(
        grants > initialGrants && receiver.moving(),
        kind + " precondition",
      );
      const dual = await page.evaluate(
        () => window.samples.at(-1).training.dual,
      );
      assert(dual > priorDual, kind + " fresh video with both sticks");
      priorDual = dual;
      const priorDrops = dropped;
      const start = performance.now();
      if (kind === "offline") disconnected = true;
      else await page.evaluate((name) => window.fault(name, true), kind);
      while (receiver.moving() && performance.now() - start < 1000)
        await sleep(5);
      const stopped = performance.now();
      assert(!receiver.moving(), kind + " did not stop");
      stops[kind].push(Math.round(stopped - start));
      const blockedAt = grants;
      if (kind === "offline") {
        assert(dropped > priorDrops);
        expiry.push(Math.round(stopped - lastGrant));
        assert(stopped - lastGrant < leaseMs + 100);
      } else {
        await gate(
          kind === "freeze"
            ? "STOP · obraz zatrzymany"
            : "STOP · brak kontrolera",
        );
      }
      await sleep(400);
      if (kind === "offline") disconnected = false;
      else await page.evaluate((name) => window.fault(name, false), kind);
      await gate(locked);
      await sleep(500);
      // Releasing only the trigger while the sticks are deflected cannot re-arm.
      await page.evaluate(() => window.sticks(0, 1));
      await gate("Wycentruj drążki");
      await page.evaluate(() => window.sticks(1, 1));
      await gate(locked);
      assert.equal(
        grants,
        blockedAt,
        kind + " unexpected grant before neutral",
      );
      assert(!receiver.moving());
      await drive();
    }
    rounds++;
    console.log(extended ? "5J" : "5F", {
      rounds,
      elapsedMs: Math.round(performance.now() - started),
      grants,
      dropped,
    });
  } while (performance.now() - started < durationMs || rounds < 2);

  await page.evaluate(() => window.exit());
  await page.waitForFunction(() => window.samples.at(-1)?.event === "end");
  const samples = await page.evaluate(() => window.samples);
  const end = samples.at(-1);
  assert(end.elapsedMs >= durationMs);
  assert.equal(samples[0].event, "start");
  // enter() emits the raw record. The panel adds its emulator tag on persistence.
  assert(
    samples.every((s, i) => valid(s) && s.seq === i + 1 && s.id === end.id),
  );
  assert(end.training.frames > 0 && end.training.dual > 0);
  for (const side of ["left", "right"]) {
    assert(end.touch[side].losses >= 2 * rounds);
    assert(end.touch[side].returns >= 2 * rounds);
  }
  assert(!receiver.moving());
  assert.deepEqual(errors, []);
  console.log(
    extended ? "XR 5J OK" : "XR 5F OK",
    JSON.stringify({
      transport: loopback ? "WebRTC" : "canvas",
      elapsedMs: end.elapsedMs,
      rounds,
      grants,
      dropped,
      records: samples.length,
      training: end.training,
      stopMs: stops,
      lastGrantToExpiryMs: expiry,
      losses: [end.touch.left.losses, end.touch.right.losses],
      returns: [end.touch.left.returns, end.touch.right.returns],
    }),
  );
} finally {
  await browser.close();
}
