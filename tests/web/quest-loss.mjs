// No real media adapter, fetch, server actions or external services.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import { valid } from "../../web-next/records.mjs";

class LoonaMediaSession {
  constructor(video, _audio, notify) {
    this.video = video;
    this.notify = notify;
    window.camera = this;
  }
  async start() {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const c = canvas.getContext("2d");
    const stream = canvas.captureStream(0);
    this.track = stream.getVideoTracks()[0];
    this.video.srcObject = stream;
    let frame = 0;
    this.timer = setInterval(() => {
      if (this.frozen) return;
      c.fillStyle = frame++ % 2 ? "#045" : "#088";
      c.fillRect(0, 0, 320, 240);
      this.track.requestFrame();
    }, 40);
    await this.video.play();
    this.notify({ phase: "connected", hasVideo: true });
  }
  close() {
    clearInterval(this.timer);
    this.track.stop();
    this.video.srcObject = null;
    this.notify({ phase: "closed", hasVideo: false });
  }
}

const bundle = await build({
  stdin: {
    contents: `
    import {createRoot} from "react-dom/client";
    import {XRDevice,metaQuest3} from "iwer";
    import Panel from "./web-next/panel";
    window.device=new XRDevice(metaQuest3);
    window.device.installRuntime({forceInstall:true});
    window.samples=[];
    // IWER clears held buttons on disconnect and on XR visibility changes.
    window.hold=()=>{
      const {left,right}=window.device.controllers;
      right.updateButtonValue("trigger",1);
      left.updateAxes("thumbstick",0,-1);
      right.updateAxes("thumbstick",0,-1);
    };
    window.hud=[];
    const paint=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      if(!this.canvas.isConnected && this.canvas.width===1536){
        if(text.includes("VENOM")) window.hud=[];
        window.hud.push(text);
      }
      return paint.call(this,text,...args);
    };
    createRoot(document.querySelector("main")).render(<Panel
      saveAction={async item=>window.samples.push(structuredClone(item))}
      superviseAction={()=>{throw new Error("unexpected supervisor call")}}
    />);
  `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  plugins: [
    {
      name: "camera-fixture",
      setup(builder) {
        builder.onResolve({ filter: /\/loona-webrtc$/ }, () => ({
          path: "camera",
          namespace: "test",
        }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          contents: "export " + LoonaMediaSession.toString(),
        }));
      },
    },
  ],
  nodePaths: ["build/qa/node_modules"],
  write: false,
  bundle: true,
  jsx: "automatic",
  minify: true,
});

const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: "block",
    viewport: { width: 960, height: 600 },
  });
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  const origin = "https://quest.invalid/xr";
  await page.route("**/*", (route) => {
    if (
      route.request().url() === origin &&
      route.request().isNavigationRequest()
    )
      return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    if (route.request().url().endsWith("/api/loona/v1/reservation") && route.request().method() === "GET")
      return route.fulfill({ json: { phase: "reserved" } });
    faults.push(route.request().url());
    return route.abort();
  });
  await page.routeWebSocket("**/*", (socket) => {
    faults.push(socket.url());
    return socket.close();
  });
  await page.goto(origin);
  await page.evaluate(() => {
    window.RTCPeerConnection = undefined;
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  page.setDefaultTimeout(5000);
  const wait = async (...expected) => {
    try {
      await page.waitForFunction(
        (labels) => labels.every((label) => window.hud.includes(label)),
        expected,
      );
    } catch (error) {
      console.error(
        "Expected",
        expected,
        "found",
        await page.evaluate(() => window.hud),
        faults,
      );
      throw error;
    }
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const ready = "Gotowy · prawy spust to gaz",
    still = "■   POSTÓJ",
    moving = "●   RUCH WIRTUALNY",
    live = "●   NA ŻYWO",
    lost = "○   BRAK WIDEO",
    locked = "STOP · puść gaz i wycentruj drążki";
  await button("Loona · panel sterowania").click();
  await page.waitForFunction(
    () => window.camera?.video.getVideoPlaybackQuality().totalVideoFrames > 3,
  );
  await page.locator('[data-xr-mode="simulation"]').click();
  await page.getByRole("button", { name: /^(Symulacja · )?Wejdź do VR$/ }).click();
  const drive = async () => {
    await page.evaluate(() => {
      const { left, right } = window.device.controllers;
      right.updateButtonValue("trigger", 0);
      left.updateAxes("thumbstick", 0, 0);
      right.updateAxes("thumbstick", 0, 0);
    });
    await wait(live, still, ready, "X/Y · OK", "A/B · OK");
    await page.evaluate(() => window.hold());
    await wait(live, moving);
  };
  await drive();
  await page.waitForFunction(() =>
    window.samples.some((s) => s.dualStickSamples > 0),
  );
  const start = performance.now();
  await page.evaluate(() => {
    window.camera.frozen = true;
  });
  await wait(still, "STOP · obraz zatrzymany");
  const stopMs = Math.round(performance.now() - start);
  await wait(still, lost, "Brak aktualnych klatek");
  const hideMs = Math.round(performance.now() - start);
  await page.evaluate(() => {
    window.camera.frozen = false;
  });
  await wait(live, still, locked);
  console.log({ stopMs, hideMs });
  for (const side of ["left", "right"]) {
    await drive();
    await page.evaluate((hand) => {
      window.device.controllers[hand].connected = false;
    }, side);
    await wait(
      live,
      still,
      "STOP · brak kontrolera",
      side === "left" ? "X/Y · brak" : "A/B · brak",
    );
    await page.evaluate((hand) => {
      window.device.controllers[hand].connected = true;
      window.hold();
    }, side);
    await wait(live, still, locked, "X/Y · OK", "A/B · OK");
    console.log("Touch loss and restart lock", side);
  }
  await drive();
  await page.evaluate(() => window.device.updateVisibilityState("hidden"));
  await page.waitForFunction(() =>
    window.samples.some((s) => s.event === "hidden"),
  );
  await page.evaluate(() => {
    window.camera.video.pause();
    window.camera.frozen = true;
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.device.updateVisibilityState("visible"));
  await page.waitForFunction(() =>
    window.samples.some((s) => s.event === "visible"),
  );
  await wait(lost, still);
  await page.evaluate(() => window.hold());
  await page.evaluate(() => {
    window.camera.frozen = false;
  });
  await wait(live, still, locked);
  await drive();
  await page.waitForFunction(() => {
    const resume = window.samples.find((s) => s.event === "visible");
    return window.samples.some(
      (s) => s.dualStickSamples > resume.dualStickSamples,
    );
  });
  await page.evaluate(() =>
    window.device.controllers.left.updateButtonValue("x-button", 1),
  );
  await page.waitForFunction(() =>
    window.samples.some((s) => s.event === "end"),
  );
  await button("Zamknij podgląd").click();
  const samples = await page.evaluate(() =>
    window.samples.filter((s) => s.event),
  );
  const end = samples.at(-1),
    resume = samples.find((s) => s.event === "visible");
  const hidden = samples.find((s) => s.event === "hidden");
  assert.equal(hidden.touch.status, "STOP · ukrycie XR");
  assert(!hidden.touch.left.tracked && !hidden.touch.right.tracked);
  assert.equal(end.touch.status, "STOP · X / wyjście");
  for (const hand of ["left", "right"]) {
    assert(end.touch[hand].losses >= 2 && end.touch[hand].returns >= 2);
  }
  assert(samples.every((s) => valid(s) && !s.training));
  assert.equal(new Set(samples.map((s) => s.id)).size, 1);
  assert(
    end.combined &&
      end.movingWithVideo &&
      end.dualStickSamples > resume.dualStickSamples,
  );
  assert.equal(
    await page.evaluate(() => window.camera.track.readyState),
    "ended",
  );
  assert.deepEqual(faults, []);
  console.log(
    "XR hide, paused stream, visible, fresh frames, manual re-arm and exit passed.",
    { frames: end.frames, dual: end.dualStickSamples },
  );
} finally {
  await browser.close();
}
