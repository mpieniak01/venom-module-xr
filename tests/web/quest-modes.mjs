import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

// Use the production panel with a Quest UA and a deliberately unavailable XR
// runtime. A browser window must never silently turn into the PC emulator.
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import App from "./web-next/panel";
      window.samples = [];
      createRoot(document.querySelector("main")).render(
        <App saveAction={async item => window.samples.push(item)} />);
    `,
    loader: "tsx", resolveDir: process.cwd(),
  },
  plugins: [{
    name: "fixture",
    setup(builder) {
      builder.onResolve({ filter: /loona-webrtc/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: `
        export class LoonaMediaSession {
          constructor(video, audio, notify) { this.notify = notify; }
          start() {
            this.connectedPeerId = "a".repeat(36);
            this.notify({hasVideo: true, phase: "connected"});
          }
          close() { this.notify({phase: "closed"}); }
        }` }));
    },
  }],
  nodePaths: ["build/qa/node_modules"], bundle: true, jsx: "automatic", write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});

const origin = "http://127.0.0.1:47123";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    userAgent: "Mozilla/5.0 (Linux; Android 14; Meta Quest 3) AppleWebKit/537.36 Mobile Safari/537.36",
    serviceWorkers: "block",
  });
  const unexpected = [];
  const reservations = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => unexpected.push(error.message));
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.isNavigationRequest() && url.origin === origin && url.pathname === "/xr")
      return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    if (url.origin === origin && url.pathname === "/api/loona/v1/reservation") {
      reservations.push(request.method());
      return route.fulfill({ json: { phase: "reserved" } });
    }
    unexpected.push(request.url());
    return route.abort();
  });
  await page.addInitScript(() => {
    window.focused = false;
    document.hasFocus = () => window.focused;
    window.supported = false;
    window.ar = false;
    window.requests = [];
    Object.defineProperty(navigator, "xr", { value: {
      isSessionSupported: async mode => mode === "immersive-vr" ? window.supported : mode === "immersive-ar" && window.ar,
      requestSession: async (mode, options) => {
        window.requests.push({ mode, gesture: navigator.userActivation.isActive, ...(options ? { options } : {}) });
        throw new DOMException("Test rejection", "NotAllowedError");
      },
    } });
  });

  const rider = page.locator("[data-rider-live]");
  const loona = page.locator("[data-loona-preview]");
  const unsupported = page.locator('[data-xr-state="unsupported"][data-xr-input="touch"]');
  const ready = page.locator('[data-xr-state="window"][data-xr-input="touch"]');
  async function noPC() {
    assert.equal(await page.locator("[data-xr-tools], [data-xr-sight], [data-xr-state=emulator]").count(), 0);
    assert.equal(await page.getByRole("button", { name: /emulator|Autotest|z PC/i }).count(), 0);
    assert.equal(await page.evaluate(() => window.samples.some(s => s.emulated)), false);
  }
  for (const query of ["", "?rider=live", "?quest=1"]) {
    const launcher = query === "?quest=1";
    const dedicated = query === "?rider=live";
    if (launcher) await page.setViewportSize({ width: 640, height: 480 });
    await page.goto(origin + "/xr" + query);
    if (launcher) {
      // The library URL must stay VR-only even if the browser hides headset UA.
      await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0" }));
    }
    await page.addScriptTag({ content: outputFiles[0].text });
    await unsupported.waitFor();
    if (!dedicated) {
      // The room-scene flow is independent from robots and Raw Camera Access.
      await page.locator("[data-quest-spatial]").click();
      await page.locator('[data-spatial-capability="unavailable"]').waitFor();
      assert(await page.locator("[data-spatial-start]").isDisabled());
      assert.equal(await page.locator("[data-spatial-files]").count(), 0);
      assert.equal(await page.evaluate(() => window.requests.length), 0);
      await page.getByRole("button", { name: "Powrót do XR" }).click();
      await unsupported.waitFor();
      await page.evaluate(() => { window.ar = true; });
      await page.locator("[data-quest-spatial]").click();
      await page.locator('[data-spatial-capability="possible"]').waitFor();
      await page.locator("[data-spatial-start]").click();
      await page.locator('[data-capture-stage="permission"]').waitFor();
      assert.equal(await page.locator("[data-spatial-files]").count(), 0);
      assert.deepEqual(await page.evaluate(() => window.requests), [{
        mode: "immersive-ar", gesture: true,
        options: { requiredFeatures: ["local", "plane-detection"], optionalFeatures: ["mesh-detection"] },
      }]);
      assert.equal(reservations.length, 0);
      await page.evaluate(() => { window.ar = false; window.requests = []; });
      await page.getByRole("button", { name: "Powrót do XR" }).click();
      await unsupported.waitFor();
      await page.evaluate(() => { Object.defineProperty(window, "XRWebGLBinding", { value: undefined }); });
      await page.locator("[data-quest-vision]").click();
      await page.getByText(/Przeglądarka nie udostępnia/).waitFor();
      assert.equal(await page.evaluate(() => window.requests.length), 0);
      assert.equal(reservations.length, 0);
    }
    assert(await rider.isDisabled());
    await noPC();
    if (launcher) {
      assert(await page.locator("[data-quest-launcher]").isVisible());
      assert.equal(await page.locator("[data-xr-mode]").count(), 0);
      assert(await loona.isDisabled());
    } else if (!dedicated) {
      assert(await loona.isDisabled());
      await page.locator('[data-xr-mode="simulation"]').click();
      assert(await page.locator("[data-rider-demo]").isDisabled());
      await page.getByRole("button", { name: /Tor treningowy/ }).click();
      assert.equal(await page.locator("[data-xr-enter]:enabled:visible").count(), 0);
      await noPC();
      await page.locator('[data-xr-mode="physical"]').click();
    }

    await page.evaluate(() => {
      window.supported = true;
      window.dispatchEvent(new Event("focus"));
    });
    await ready.waitFor();
    assert(await rider.isEnabled());
    if (!dedicated) assert(await loona.isEnabled());

    await page.evaluate(() => {
      window.supported = false;
      window.dispatchEvent(new Event("pageshow"));
    });
    await unsupported.waitFor();
    // A sleeping headset can change focus without firing a window event.
    await page.evaluate(() => { window.supported = window.focused = true; });
    await ready.waitFor();
    await page.evaluate(() => {
      window.supported = false;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await unsupported.waitFor();
    await page.evaluate(() => { window.supported = true; });
    await page.locator("[data-xr-retry]").click();
    await ready.waitFor();
    assert.deepEqual(await page.evaluate(() => window.requests), []);
    if (launcher) {
      for (const button of [rider, loona]) {
        const box = await button.boundingBox();
        assert(box && box.y + box.height <= 480 && box.x >= 0 && box.x + box.width <= 640);
        await button.evaluate(el => el.click());
      }
      await page.context().setOffline(true);
      await page.getByText(/Brak sieci/).waitFor();
      assert(await rider.isDisabled());
      assert(await loona.isDisabled());
      await page.context().setOffline(false);
      await page.getByText(/Brak sieci/).waitFor({ state: "hidden" });
      assert.deepEqual(await page.evaluate(() => window.requests), []);
    }
    assert.deepEqual(reservations, []);
    await rider.click();
    await page.getByRole("alert").filter({ hasText: "NotAllowedError" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.requests), [{ mode: "immersive-vr", gesture: true }]);
    if (launcher) {
      await loona.click();
      const drive = page.locator("[data-xr-physical]");
      await drive.waitFor();
      assert.deepEqual(reservations, ["GET"]);
      assert.equal(await rider.count(), 0);
      await drive.click();
      await page.getByRole("alert").filter({ hasText: "NotAllowedError" }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.requests), [
        { mode: "immersive-vr", gesture: true }, { mode: "immersive-vr", gesture: true },
      ]);
      await page.getByRole("button", { name: "Wróć do wyboru robota" }).click();
      await rider.waitFor();
      assert(await loona.isEnabled());
      assert.deepEqual(reservations, ["GET"]);
    }
    assert(await ready.isVisible());
    assert(await rider.isEnabled());
    await noPC();
  }
  for (const [lang, open, drive, back] of [
    ["en", "Loona · open camera", "Drive Loona in VR", "Back to robot selection"],
    ["de", "Loona · Kamera öffnen", "Loona in VR steuern", "Zurück zur Roboterauswahl"],
  ]) {
    await page.goto(origin + "/xr?quest=1");
    await page.evaluate(locale => {
      document.documentElement.lang = locale;
      window.supported = true;
    }, lang);
    await page.addScriptTag({ content: outputFiles[0].text });
    await ready.waitFor();
    await page.getByRole("button", { name: open }).click();
    await page.getByRole("button", { name: drive }).waitFor();
    await page.getByRole("button", { name: back }).click();
    await rider.waitFor();
    assert.deepEqual(await page.evaluate(() => window.requests), []);
  }
  assert.deepEqual(reservations, ["GET", "GET", "GET"]);
  // Abort an in-flight reservation as if the page entered the back-forward cache.
  const requestStarted = Promise.withResolvers();
  await page.route("**/api/loona/v1/reservation", route => {
    requestStarted.resolve();
    return route.fulfill({ json: { phase: "reserving" } });
  }, { times: 1 });
  await loona.click();
  await requestStarted.promise;
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await loona.click();
  await page.locator("[data-xr-physical]").waitFor();
  assert.equal(reservations.length, 4);
  await verifyCameraTexture(browser);
  assert.deepEqual(unexpected, []);
  console.log("Quest main, Rider and library panels: WebXR recovery, offline, trusted gestures, robot switch, no PC fallback or real network");
} finally {
  await browser.close();
}

// Synthetic pixels only. Exercise the same opaque texture -> JPEG source path
// without asking for camera permissions or contacting a host.
async function verifyCameraTexture(browser) {
  const page = await browser.newPage();
  await page.route("**/*", route => route.abort());
  const { outputFiles } = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import * as THREE from "three";
      import { cameraSampler } from "./web-next/quest-vision";
      const renderer = new THREE.WebGLRenderer();
      const raw = document.createElement("canvas");
      const image = document.createElement("canvas");
      image.width = 320;
      image.height = 240;
      const paint = image.getContext("2d");
      paint.fillStyle = "red";
      paint.fillRect(0, 0, 320, 120);
      paint.fillStyle = "green";
      paint.fillRect(0, 120, 320, 120);
      const gl = renderer.getContext();
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
      renderer.xr.getBinding = () => ({ getCameraImage: () => texture });
      const reader = cameraSampler(renderer, raw);
      reader.read({ width: 320, height: 240 });
      window.colors = [40, 180].map(y => Array.from(raw.getContext("2d").getImageData(10, y, 1, 1).data));
      reader.dispose();
      renderer.dispose();
    ` },
    bundle: true, write: false,
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => window.colors), [[255, 0, 0, 255], [0, 128, 0, 255]]);
  await page.close();
}
