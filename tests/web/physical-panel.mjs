// Both entry paths, with a video canvas, IWER and an in-memory pilot. No network.
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const fakeCamera = `
  export class LoonaMediaSession {
    constructor(video, audio, notify) {
      this.video = video;
      this.notify = notify;
    }
    async start() {
      if (window.pendingClose) {
        this.notify({hasVideo:false, phase:"closed", issue:"stopping"});
        return;
      }
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      this.timer = setInterval(() => {
        ctx.fillStyle = "hsl(" + Date.now() % 360 + ",80%,50%)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }, 40);
      this.video.srcObject = canvas.captureStream(25);
      await this.video.play();
      this.connectedPeerId = "a".repeat(36);
      this.notify({hasVideo:true, phase:"connected"});
    }
    close() {
      clearInterval(this.timer);
      this.notify({phase:"closed"});
    }
  }`;
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import App from "./web-next/panel";
      import { XRDevice, metaQuest3 } from "iwer";
      if (location.search === "?iwer") {
        window.device = new XRDevice(metaQuest3);
        window.device.installRuntime({forceInstall:true});
      }
      createRoot(document.querySelector("main")).render(<App/>);`,
    loader: "tsx", resolveDir: process.cwd(),
  },
  plugins: [{
    name: "fixture",
    setup(builder) {
      // Replay exercises input, canvas HUD, video and the real control clock.
      // Avoid software GPU stalls on CI. immersive.mjs covers stereo rendering.
      if (process.argv.includes("--trace-course")) {
        builder.onLoad({filter:/\/web-next\/scene\.ts$/}, async ({path}) => {
          const source = await readFile(path, "utf8");
          const draw = "renderer.render(scene, camera);";
          assert.ok(source.includes(draw));
          return {contents: source.replace(draw, "scene.updateMatrixWorld();"), loader:"ts"};
        });
      }
      builder.onResolve({filter:/loona-webrtc/}, args => ({path:args.path, namespace:"fixture"}));
      builder.onLoad({filter:/.*/, namespace:"fixture"}, () => ({contents:fakeCamera}));
    },
  }],
  nodePaths: ["build/qa/node_modules"],
  bundle: true, jsx: "automatic", write: false, define: {"process.env.NODE_ENV": '"production"'},
});

const browser = await chromium.launch({args:["--enable-unsafe-swiftshader"]});
try {
  for (const headset of [false, true]) {
    const page = await browser.newPage({serviceWorkers:"block", ...(headset ? {userAgent:"Mozilla/5.0 (Quest 3) OculusBrowser/40.0"} : {}), viewport:{width:640, height:480}});
    const calls = [], samples = [];
    let reject = false;
    let pilot = "available", reservations = 0;
    page.setDefaultTimeout(7500);
    await page.route("**/*", route => {
      const req = route.request();
      if (req.url().endsWith("/api/vision/v1/live")) {
        const row = req.postDataJSON();
        samples.push(row.source_id);
        return route.fulfill({json:{...row, profile:"hog", origin:"upload", width:300, height:150,
          objects:[{label:"fixture", score:1, track_id:1, bbox:[20,20,40,40], motion:"moving", center_offset:[-0.8,-0.6], distance_m:null}]}});
      }
      if (req.url().endsWith("/api/loona/v1/reservation")) {
        if (req.method() === "POST") {
          reservations++;
          pilot = "reserving";
        } else if (pilot === "reserving") pilot = "reserved";
        return route.fulfill({ json: { phase: pilot } });
      }
      if (req.url().endsWith("/teleop")) {
        const body = req.postDataJSON();
        calls.push(body);
        if (reject) return route.fulfill({status:409, json:{detail:"TELEOP_NOT_RESERVED"}});
        const state = {neutral:"ready", hold:"held", move:"moving"}[body.intent];
        return route.fulfill({json:{token:"fixture", state}});
      }
      if (req.url().endsWith("/stop")) calls.push("stop");
      return req.isNavigationRequest()
        ? route.fulfill({contentType:"text/html", body:"<main></main>"})
        : route.fulfill({status:204});
    });
    async function until(predicate) {
      for (let i=0; i<100 && !predicate(calls.at(-1)); ++i) await delay(25);
      if (!predicate(calls.at(-1))) {
        const gate = await page.locator("[data-xr-gate]").allTextContents();
        const hud = await page.evaluate(() => window.hud?.["90,960"]);
        assert.fail(JSON.stringify({headset, gate, hud, recent:calls.slice(-3)}));
      }
    }
    await page.goto("http://localhost:3300/xr" + (headset ? "?iwer" : ""));
    if (headset) await page.evaluate(() => {
      // Read the actual immersive HUD. The DOM gate only exists on desktop.
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      window.hud = {};
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
        if (this.canvas.width === 1536 && this.canvas.height === 992)
          window.hud[x + "," + y] = text;
        return fillText.call(this, text, x, y, ...rest);
      };
    });
    await page.addScriptTag({content:outputFiles[0].text});
    const button = name => page.getByRole("button", {name, exact:true});
    const preview = page.locator("[data-loona-preview]:enabled");
    await preview.waitFor();
    await preview.evaluate(b => b.click());
    await delay(80);
    assert.equal(reservations, 0, "programmatic clicks cannot reserve a pilot");
    pilot = "other";
    await preview.click();
    await page.getByText(/Pilot Loony zajęty/).first().waitFor();
    pilot = "lost";
    await preview.click();
    await page.getByText(/Pilot Loony niedostępny/).first().waitFor();
    assert.equal(reservations, 0, "no takeover or renewal");
    assert.equal(await page.locator("[data-xr-physical]").count(), 0);
    pilot = "available";
    await page.evaluate(() => { window.pendingClose = true; });
    await button("Loona · panel sterowania").click();
    await page.getByText(/Loona nie potwierdziła zamknięcia/).first().waitFor();
    assert.equal(await page.getByRole("button", {name:/Steruj Looną/}).count(), 0);
    assert.deepEqual(calls, []);
    await page.evaluate(() => { window.pendingClose = false; });
    await button("Loona · panel sterowania").click();
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    const drive = button(headset ? "Steruj Looną w VR" : "Steruj Looną z PC");
    async function exitKeyboard() {
      await page.keyboard.down("Escape");
      await drive.waitFor();
      await page.keyboard.up("Escape");
    }
    await drive.waitFor();
    assert.equal(await page.locator("input[data-xr-physical]").count(), 0);
    await drive.evaluate(b => b.click());
    await delay(80);
    assert.equal(calls.length, 0);
    if (!headset) await page.locator("[data-xr-sight]").selectOption("direct");
    assert.equal(reservations, 1);
    assert.deepEqual(samples, []);
    const withVision = headset && !process.argv.includes("--trace-course");
    if (withVision) await page.locator("[data-xr-vision]").selectOption("on");
    await drive.click();
    if (headset) await page.locator('[data-xr-state="immersive"][data-xr-input="touch"]').waitFor();
    // Allow software WebGL to warm up before the first non-neutral input.
    await until(c => c?.token === "fixture" && c.frame >= 25);
    if (withVision) assert.equal(samples[0], "loona");
    else assert.deepEqual(samples, []);
    if (headset) {
      await driveCourse(page, calls, until);
      if (process.argv.includes("--trace-course")) console.log("COURSE", JSON.stringify(calls));
      await page.evaluate(() => window.device.controllers.left.updateButtonValue("x-button", 1));
    } else {
      await page.keyboard.down("ArrowUp");
      await until(c => c?.head > 400);
      await page.keyboard.up("ArrowUp");
      await page.keyboard.down("m");
      await until(c => c?.head === 400);
      await page.keyboard.up("m");
      // Direction alone starts at base speed. Releasing boost must not interrupt motion.
      await until(c => c?.intent === "neutral" && c.head === undefined && c.token === "fixture");
      await page.locator("[data-xr-gate]").filter({hasText:"Gotowy"}).waitFor();
      await page.keyboard.down("w");
      await until(c => c?.direction === "forward" && c.speed === 24);
      const base = calls.length - 1;
      // The right stick cannot interrupt active longitudinal control.
      await page.keyboard.down("ArrowLeft");
      await delay(120);
      await page.keyboard.up("ArrowLeft");
      await delay(120);
      await page.keyboard.down("u");
      await until(c => c?.speed === 40);
      await page.locator("[data-xr-gate]").filter({hasText:"Pilot przyjął ruch · 40/40"}).waitFor();
      await page.keyboard.up("u");
      await until(c => c?.speed === 24);
      assert(calls.slice(base).every(c => c.direction === "forward" && c.speed > 0));
      await page.keyboard.down("u");
      await until(c => c?.speed === 40);
      const begin = calls.length;
      await page.evaluate(() => document.querySelector("video").pause());
      await delay(800);
      const during = calls.slice(begin);
      assert(during.length >= 3 && during.every(c => c.intent === "move" && c.observation === "direct"));
      assert.equal(during.at(-1).frame, during.at(-2).frame);
      await page.locator("[data-xr-gate]").filter({hasText:"Brak obrazu"}).waitFor();
      await page.keyboard.down("q");
      await until(c => c === "stop");
      await page.keyboard.up("q");
      await delay(300);
      assert.equal(calls.at(-1), "stop");
      await page.evaluate(() => document.querySelector("video").play());
      await exitKeyboard();
    }
    await drive.waitFor();
    assert.equal(calls.at(-1), "stop");
    const count = calls.length;
    await delay(250);
    assert.equal(calls.length, count);
    if (!headset) {
      await page.keyboard.up("u");
      await page.keyboard.up("w");
      await page.locator('[data-xr-mode="simulation"]').click();
      await button("Symulacja · Uruchom emulator Quest 3").click();
      await button("Wyjdź z VR").waitFor();
      await page.keyboard.down("u");
      await page.keyboard.down("w");
      await delay(300);
      await page.keyboard.up("u");
      await page.keyboard.up("w");
      await page.keyboard.press("Escape", {delay:180});
      await page.locator('[data-xr-mode="physical"]').click();
      await drive.waitFor();
      assert.equal(calls.length, count);
      assert.equal(await page.locator("[data-xr-sight]").inputValue(), "camera");
      reject = true;
      await drive.click();
      await page.locator("[data-xr-gate]").filter({hasText:/rezerwację pilota.*HTTP 409/}).waitFor();
      await delay(300);
      assert.equal(calls.length, count + 2);
      assert.equal(calls.at(-1), "stop");
      await exitKeyboard();
      await drive.waitFor();
      await page.getByRole("alert").filter({hasText:"HTTP 409"}).waitFor();
    }
    await page.close();
    console.log("OK", headset ? "WebXR via IWER" : "keyboard", "STOP and disarm");
  }
} finally {
  await browser.close();
}


// One uninterrupted Quest session. Only the local canvas and intercepted pilot are used.
async function driveCourse(page, calls, until) {
  async function touch({ x = 0, y = 0, turn = 0, tilt = 0, gas = .5, brake = 0, center = 0 }) {
    await page.evaluate(([x, y, turn, tilt, gas, brake, center]) => {
      const {left, right} = window.device.controllers;
      left.updateAxes("thumbstick", x, y);
      right.updateAxes("thumbstick", turn, tilt);
      right.updateButtonValue("trigger", gas);
      right.updateButtonValue("thumbstick", center);
      left.updateButtonValue("trigger", brake);
    }, [x, y, turn, tilt, gas, brake, center]);
  }

  async function change(input, direction) {
    const start = calls.length;
    await touch(input);
    await until(c => c?.direction === direction);
    const segment = calls.slice(start);
    const stop = segment.indexOf("stop");
    const fresh = segment.findIndex((c, i) => i > stop && c?.intent === "neutral" && !c.token);
    const first = segment.findIndex(c => c?.direction === direction);
    assert.ok(stop >= 0 && fresh > stop && fresh < first, JSON.stringify(segment));
    assert.ok(!segment.slice(stop + 1, first).some(c => c.intent === "move"));
  }

  await touch({y:-1, gas:0});
  await until(c => c?.direction === "forward" && c.speed === 24);
  const start = calls.length - 1;
  await touch({y:-1});
  await until(c => c?.direction === "forward" && c.speed === 32);
  await touch({x:-.7, y:-1, gas:.75, tilt:-1});
  await until(c => c?.steer < 0 && c.speed === 36 && c.head > 400);
  await touch({x:.7, y:-1, tilt:1});
  await until(c => c?.steer > 0 && c.speed === 32 && c.head < 400);
  await touch({y:-1, center:1});
  await until(c => c?.direction === "forward" && !c.steer && c.head === 400);
  await touch({y:-1});
  await delay(2600);
  const hud = await page.evaluate(() => Object.values(window.hud));
  for (const label of ["32 / 40", "Przód · prosto", "Kamera · cel", "400"])
    assert.ok(hud.includes(label), JSON.stringify(hud));
  const run = calls.slice(start);
  assert.ok(run.length > 10 && run.every(c => c.direction === "forward"));
  assert.ok(run.at(-1).frame > run[0].frame + 25);
  console.log("OK sustained forward, both arcs and head up/down/center", run.length, "samples");

  await change({x:-.7, y:1}, "backward");
  assert.ok(calls.at(-1).steer < 0);
  await touch({x:.7, y:1});
  await until(c => c?.direction === "backward" && c.steer > 0);
  await touch({y:1, turn:-1});
  await until(c => c?.direction === "backward" && !c.steer);
  await change({turn:-1}, "left");
  await change({turn:1}, "right");
  await touch({turn:1, brake:1});
  await until(c => c === "stop");
  await page.waitForFunction(() => window.hud["90,960"]?.includes("hamulec"));
  const brake = calls.length;
  await touch({turn:1});
  await delay(400);
  assert.ok(!calls.slice(brake).some(c => c.intent === "move"));
  await touch({gas:0});
  await until(c => c?.intent === "neutral" && c.token);
  await page.waitForFunction(() => window.hud["90,960"]?.includes("Gotowy"));
  await touch({y:-1});
  await until(c => c?.direction === "forward");
  const releasedAt = calls.length;
  await touch({gas:0, y:-1});
  await until(c => c?.direction === "forward" && c.speed === 24);
  assert(calls.slice(releasedAt).every(c => c.direction === "forward" && c.speed > 0));
  await touch({gas:0});
  await until(c => c?.intent === "neutral" && c.token && calls.slice(releasedAt).includes("stop"));
  const stopped = calls.slice(releasedAt);
  assert(!stopped.slice(stopped.indexOf("stop") + 1).some(c => c.intent === "move"));
  await touch({y:-1});
  await until(c => c?.direction === "forward");
  await touch({brake:1, gas:0});
  await until(c => c === "stop");
  console.log("OK reverse arcs, both pivots, brake interlock, neutral rearm, boost release and stick stop");
}
