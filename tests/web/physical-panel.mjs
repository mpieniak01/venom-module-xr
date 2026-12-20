// Both entry paths, with a video canvas, IWER and an in-memory pilot. No network.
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
    const page = await browser.newPage({serviceWorkers:"block", viewport:{width:640, height:480}});
    const calls = [];
    let reject = false;
    page.setDefaultTimeout(7500);
    await page.route("**/*", route => {
      const req = route.request();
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
        assert.fail(JSON.stringify({headset, gate, recent:calls.slice(-3)}));
      }
    }
    await page.goto("http://localhost:3300/xr" + (headset ? "?iwer" : ""));
    await page.addScriptTag({content:outputFiles[0].text});
    const button = name => page.getByRole("button", {name, exact:true});
    await button("Włącz kamerę Loony").click();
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
    await drive.click();
    // Allow software WebGL to warm up before the first non-neutral input.
    await until(c => c?.token === "fixture" && c.frame >= 25);
    if (headset) {
      await page.evaluate(() => {
        const {left, right} = window.device.controllers;
        right.updateButtonValue("trigger", .5);
        left.updateAxes("thumbstick", 0, -1);
      });
      await until(c => c?.speed === 20);
      await page.evaluate(() => window.device.controllers.left.updateButtonValue("trigger", 1));
      await until(c => c === "stop");
      await page.evaluate(() => window.device.controllers.left.updateButtonValue("x-button", 1));
    } else {
      await page.keyboard.down("ArrowUp");
      await until(c => c?.head > 400);
      await page.keyboard.up("ArrowUp");
      await page.keyboard.down("m");
      await until(c => c?.head === 400);
      await page.keyboard.up("m");
      // Wait for a neutral sample after centering, then let the pilot see throttle
      // before applying direction. Keyboard events can span different XR frames.
      await until(c => c?.intent === "neutral" && c.head === undefined && c.token === "fixture");
      await page.locator("[data-xr-gate]").filter({hasText:"Gotowy"}).waitFor();
      await page.keyboard.down("u");
      await until(c => c?.intent === "hold");
      await page.keyboard.down("w");
      await until(c => c?.speed === 40);
      await page.locator("[data-xr-gate]").filter({hasText:"Pilot przyjął ruch · 40/40"}).waitFor();
      await page.keyboard.down("q");
      await until(c => c === "stop");
      await page.keyboard.up("q");
      await delay(300);
      assert.equal(calls.at(-1), "stop");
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
      await button("Symulacja · Uruchom emulator Quest 3").click();
      await button("Wyjdź z VR").waitFor();
      await page.keyboard.down("u");
      await page.keyboard.down("w");
      await delay(300);
      await page.keyboard.up("u");
      await page.keyboard.up("w");
      await exitKeyboard();
      await drive.waitFor();
      assert.equal(calls.length, count);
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
