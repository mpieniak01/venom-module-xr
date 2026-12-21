import { createReceiver } from "../../web-next/watchdog.ts";
// Offline integration test. No network request reaches a robot or Venom.
import { allowed } from "../../scripts/policy.mjs";
import { valid, validEntry } from "../../web-next/records.mjs";
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";

async function bundle(contents) {
  const result = await build({
    stdin: { contents, loader: "tsx", resolveDir: process.cwd() },
    nodePaths: ["build/qa/node_modules"],
    write: false,
    bundle: true,
    jsx: "automatic",
    minify: true,
  });
  return result.outputFiles[0].text;
}

const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const mediaRequests = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (route.request().url().endsWith("/api/loona/v1/reservation") && route.request().method() === "GET")
      return route.fulfill({ json: { phase: "reserved" } });
    if (url.pathname.startsWith("/api/loona/")) {
      mediaRequests.push([req.method(), url.pathname + url.search]);
      return route.fulfill({ status: 409, json: {} });
    }
    requests.push(route.request().url());
    return route.fulfill({
      contentType: "text/html",
      body: "<main></main>",
    });
  });
  await page.goto("http://localhost:3300/xr");
  await page.addScriptTag({
    content: await bundle(`
    import {XRDevice,metaQuest3} from "iwer";
    window.device=new XRDevice(metaQuest3);
    window.device.installRuntime({forceInstall:true});
    window.labels=new Set();
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){
      window.labels.add(text);
      return original.call(this,text,...args);
    };
  `),
  });
  const receiver = createReceiver();
  let disconnected = false;
  let lastMove = 0;
  let dropped = 0;
  await page.exposeFunction("exchangeXR", (pulse) => {
    if (disconnected) {
      dropped++;
      throw new Error("offline");
    }
    const reply = receiver.accept(pulse);
    if (reply.state === "moving") lastMove = performance.now();
    return reply;
  });
  const panelBundle = await bundle(`
    import {createRoot} from "react-dom/client";
    import App from "./web-next/panel";
    window.samples = [];
    createRoot(document.querySelector("main")).render(
      <App superviseAction={window.exchangeXR} readAction={async()=>structuredClone(window.mockReport)} saveAction={async item => { window.samples.push(item); }}/>
    );
  `);
  await page.addScriptTag({ content: panelBundle });
  page.setDefaultTimeout(10000);
  const resumed = await page.evaluate(() => {
    const video = document.querySelector("video");
    let plays = 0;
    const play = video.play;
    video.play = async () => {
      plays++;
    };
    video.srcObject = new MediaStream();
    video.dispatchEvent(new Event("loadedmetadata"));
    video.srcObject = null;
    video.play = play;
    return plays;
  });
  assert.equal(resumed, 1);
  await page.locator('[data-xr-mode="simulation"]').click();
  await page.locator("canvas").click();
  await page.evaluate(() => {
    const request = navigator.xr.requestSession.bind(navigator.xr);
    navigator.xr.requestSession = async (...args) => {
      navigator.xr.requestSession = request;
      throw new DOMException("Test", "SecurityError");
    };
  });
  await page.getByText("Wejdź do VR", { exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "SecurityError" }).waitFor();
  await page.getByText("Wejdź do VR", { exact: true }).click();
  await page.waitForFunction(
    () => window.labels.has("X/Y · OK") && window.labels.has("A/B · OK"),
  );
  await page.waitForFunction(
    () =>
      window.labels.has("LEWY   ·   HAMULEC") &&
      window.labels.has("PRAWY   ·   PRZYSPIESZ") &&
      window.labels.has("Gotowy · wychyl drążek"),
  );
  await page.evaluate(() => {
    window.device.controllers.right.updateButtonValue("trigger", 1);
    window.device.controllers.left.updateAxes("thumbstick", 0, -1);
  });
  await page.waitForFunction(() => window.labels.has("●   RUCH WIRTUALNY"));
  await page.evaluate(() => {
    window.labels.clear();
    window.device.controllers.left.updateAxes("thumbstick", 0, 0);
    window.device.controllers.right.updateButtonValue("trigger", 0.5);
  });
  await page.waitForFunction(
    () => window.labels.has("■   POSTÓJ") && window.labels.has("Prawy spust · 50%"),
  );
  await page.evaluate(() => {
    window.labels.clear();
    window.device.controllers.right.updateButtonValue("b-button", 1);
    window.device.controllers.right.updateAxes("thumbstick", 1, 0);
  });
  await page.waitForFunction(() => window.labels.has("■   POSTÓJ"));
  await page.evaluate(() => {
    const { right } = window.device.controllers;
    window.labels.clear();
    right.updateButtonValue("b-button", 0);
    right.updateButtonValue("trigger", 0);
    right.updateAxes("thumbstick", 0, 0);
  });
  await page.waitForFunction(() => window.labels.has("Gotowy · wychyl drążek"));
  await page.evaluate(() => window.device.controllers.right.updateAxes("thumbstick", 0, -1));
  await page.waitForFunction(() => window.labels.has("Głowa   +30°"));
  await page.evaluate(() => {
    window.labels.clear();
    const { right } = window.device.controllers;
    right.updateAxes("thumbstick", 0, 0);
    right.updateButtonValue("thumbstick", 1);
  });
  await page.waitForFunction(() => window.labels.has("Głowa   0°"));
  await page.evaluate(() =>
    window.device.controllers.right.updateButtonValue("thumbstick", 0),
  );
  await page.evaluate(() =>
    window.device.controllers.left.updateButtonValue("x-button", 1),
  );
  await page.getByText("Wejdź do VR", { exact: true }).waitFor();
  await page.getByText("Ostatnia sesja XR", { exact: true }).click();
  await page
    .getByText(
      /Oba Touch ✓.*Obraz —.*Obraz i Touch razem —.*Ruch znacznika ✓.*Przycisk B ✓/,
    )
    .waitFor();
  assert.deepEqual(mediaRequests, []);
  const samples = await page.evaluate(() => window.samples);
  const entries = samples.filter((s) => "stage" in s);
  const records = samples.filter((s) => "event" in s);
  assert(entries.every(validEntry));
  assert(entries.some((e) => e.stage === "outside"));
  assert(
    entries.some((e) => e.stage === "rejected" && e.error === "SecurityError"),
  );
  const granted = entries.find((e) => e.stage === "granted");
  assert(granted);
  const attempt = entries
    .filter((e) => e.id === granted.id)
    .sort((a, b) => a.seq - b.seq);
  assert.deepEqual(
    attempt.slice(0, 8).map((e) => e.stage),
    [
      "pointer",
      "click",
      "request",
      "granted",
      "import",
      "renderer",
      "binding",
      "bound",
    ],
  );
  assert(attempt.some((e) => e.stage === "frame"));
  assert(attempt.some((e) => e.stage === "click" && e.trusted && e.activation));
  assert(records.every(valid));
  assert(records.some((r) => r.event === "start"));
  assert(records.some((r) => r.event === "sample" && r.left && r.right));
  assert(
    records.some(
      (r) => r.event === "end" && r.movement && r.stop && !r.combined,
    ),
  );
  const sticks = (value) =>
    page.evaluate((v) => {
      const { left, right } = window.device.controllers;
      left.updateButtonValue("x-button", 0);
      right.updateButtonValue("trigger", v);
      left.updateButtonValue("trigger", 0);
      left.updateAxes("thumbstick", 0, -v);
      right.updateAxes("thumbstick", v, 0);
      window.labels.clear();
    }, value);
  const readyXR = () =>
    page.waitForFunction(() =>
      window.labels.has("Gotowy · wychyl drążek"),
    );
  await sticks(0);
  const track = page.getByRole("button", { name: /Tor treningowy/ });
  await track.click();
  await page.getByText("Wejdź do VR", { exact: true }).click();
  await readyXR();
  await page.evaluate(() => {
    const { left, right } = window.device.controllers;
    left.updateAxes("thumbstick", 0, -1);
    right.updateAxes("thumbstick", 1, 0);
    right.updateButtonValue("b-button", 1);
  });
  await page.waitForFunction(() =>
    window.samples.some(
      (s) =>
        s.touch?.dual > 0 &&
        s.touch.status === "STOP · B" &&
        !s.movement &&
        !s.training.dual,
    ),
  );
  assert(!receiver.moving());
  await page.evaluate(() =>
    window.device.controllers.right.updateButtonValue("b-button", 0),
  );
  await sticks(0);
  await readyXR();
  await sticks(1);
  await page.waitForFunction(() =>
    window.samples.some((s) => s.training?.dual > 0),
  );
  await page.waitForFunction(() => window.labels.has("Ruch wirtualny"));
  assert(receiver.moving());
  await page.evaluate(() => window.device.updateVisibilityState("hidden"));
  await page.waitForFunction(() =>
    window.samples.some((s) => s.training?.hidden),
  );
  await page.waitForTimeout(450);
  assert(!receiver.moving());
  await page.evaluate(() => window.device.updateVisibilityState("visible"));
  await page.waitForFunction(() =>
    window.samples.some((s) => s.training?.afterJoint > 0),
  );
  await page.waitForTimeout(300);
  assert(!receiver.moving());
  await sticks(0);
  await readyXR();
  await sticks(1);
  await page.waitForFunction(() =>
    window.samples.some((s) => s.training?.afterDual > 0),
  );
  await page.waitForFunction(() => window.labels.has("Ruch wirtualny"));
  assert(receiver.moving());
  await page.evaluate(() =>
    window.device.controllers.left.updateButtonValue("x-button", 1),
  );
  await page.waitForFunction(() =>
    window.samples.some((s) => s.event === "end" && s.training),
  );
  const resultXR = await page.evaluate(() =>
    window.samples.find((s) => s.event === "end" && s.training),
  );
  assert(valid(resultXR) && !resultXR.video && !resultXR.emulated);
  assert.equal(resultXR.training.hidden, 1);
  assert.equal(resultXR.training.resumed, 1);
  console.log("3I WebXR", resultXR.training);
  assert.deepEqual(mediaRequests, []);
  assert(resultXR.touch.dual > 0);
  assert(resultXR.touch.history.some(([, i]) => i === 9));
  assert(resultXR.touch.left.presses[3] === 1);
  assert(
    resultXR.touch.left.peaks[1] === 100 &&
      resultXR.touch.right.peaks[0] === 100,
  );
  assert(resultXR.touch.left.returns >= 1);
  assert(!valid({ ...resultXR, touch: { ...resultXR.touch, dual: -1 } }));
  await page.locator('[data-xr-mode="physical"]').click();
  await page.getByText("Loona · panel sterowania", { exact: true }).click();
  await page.getByText("Brak obrazu. Sprawdź rezerwację pilota i połączenie WebRTC.", { exact: true }).waitFor();
  assert(mediaRequests.length > 0);
  assert(mediaRequests.every(([method, path]) => allowed(method, path)));
  await page.reload();
  assert.match(
    await page.evaluate(() => localStorage.getItem("venom.xr.last.v1")),
    /zakończona.*Tor offline.*Wznowienia: 1/,
  );
  await page.evaluate(() => {
    window.originalXR = navigator.xr;
    localStorage.clear();
  });
  await page.addScriptTag({ content: panelBundle });
  await page.locator('[data-xr-mode="simulation"]').click();
  await page.getByText("Uruchom emulator Quest 3", { exact: true }).click();
  await page.waitForFunction(() =>
    window.samples.some((s) => s.emulated && s.both),
  );
  await page.keyboard.down("u");
  await page.keyboard.down("w");
  await page.keyboard.down("ArrowRight");
  await page.waitForFunction(() =>
    window.samples.some((s) => s.emulated && s.movement),
  );
  const waitPad = (side, selector) =>
    page.locator(`[data-pad="${side}"] ${selector}`).waitFor();
  await waitPad("left", '[data-axes="0,100"]');
  await waitPad("right", '[data-axes="100,0"]');
  await page.keyboard.up("u");
  await page.keyboard.down("Shift");
  await waitPad("left", '[data-axes="0,50"]');
  await waitPad("right", '[data-axes="50,0"]');
  await page.keyboard.down("q");
  await page.keyboard.down("o");
  await waitPad("left", '[data-control="trigger"][data-value="50"]');
  await waitPad("right", '[data-control="squeeze"][data-value="50"]');
  await page.keyboard.up("q");
  await page.keyboard.up("o");
  await page.keyboard.up("Shift");
  await page.keyboard.up("w");
  await page.keyboard.up("ArrowRight");
  for (const side of ["left", "right"])
    await waitPad(side, '[data-axes="0,0"]');
  for (const [side, key, id] of [
    ["left", "q", "trigger"],
    ["left", "e", "squeeze"],
    ["left", "c", "thumbstick"],
    ["left", "y", "y-button"],
    ["right", "u", "trigger"],
    ["right", "o", "squeeze"],
    ["right", "m", "thumbstick"],
    ["right", "r", "a-button"],
    ["right", "b", "b-button"],
  ]) {
    await page.keyboard.down(key);
    await waitPad(side, `[data-control="${id}"][data-value="100"]`);
    await page.keyboard.up(key);
    await waitPad(side, `[data-control="${id}"][data-value="0"]`);
  }
  await page.keyboard.down("x");
  await waitPad("left", '[data-control="x-button"][data-value="100"]');
  await page.keyboard.up("x");
  await page.waitForFunction(() =>
    window.samples.some((s) => s.event === "end" && s.emulated),
  );

  await page.waitForFunction(() => navigator.xr === window.originalXR);
  // Simulated source only. No diagnostic data is sent to Venom.
  await page.evaluate(() => {
    const session = window.samples.findLast((s) => s.event === "end");
    window.mockReport = {
      emulator: { session: { ...session, received: new Date().toISOString() } },
      quest: {
        session: {
          ...session,
          event: "sample",
          received: new Date().toISOString(),
          signal: 5,
          left: true,
          right: true,
          video: true,
        },
      },
      other: {},
    };
  });
  await page.getByRole("button", { name: "Diagnostyka XR" }).click();
  const dashboard = page.getByRole("region", { name: "Diagnostyka XR" });
  await dashboard.getByText("Zakończona", { exact: true }).waitFor();
  await dashboard.getByText("W próbce · Lewy ✓ · Prawy — · Obraz ✓").waitFor();
  await dashboard.getByText("W sesji · Lewy ✓ · Prawy ✓ · Obraz ✓").waitFor();
  await page.evaluate(() => {
    window.mockReport.quest.session.received = new Date(
      Date.now() - 15000,
    ).toISOString();
  });
  await dashboard.getByText("Brak nowych próbek").waitFor();
  assert.equal(await dashboard.getByText(/W próbce/).count(), 0);

  const beforeTraining = mediaRequests.length;
  await page.evaluate(() => {
    window.peers = [];
    window.RTCPeerConnection = class extends window.RTCPeerConnection {
      constructor(config) {
        super(config);
        window.peers.push(this);
      }
    };
    const capture = HTMLCanvasElement.prototype.captureStream;
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const stream = capture.apply(this, args);
      window.trainingTrack = stream.getVideoTracks()[0];
      return stream;
    };
  });
  await page.getByRole("button", { name: /Tor treningowy offline/ }).click();
  await page.getByRole("button", { name: "Loona", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Loona · panel sterowania" }).count(), 0);
  await page.getByText("Uruchom emulator Quest 3", { exact: true }).click();
  const gate = (status) =>
    page
      .locator("[data-xr-gate]")
      .filter({ hasText: status })
      .waitFor({ timeout: 5000 })
      .catch(async (error) => {
        console.error(
          "Expected gate",
          status,
          "last touch",
          await page.evaluate(
            () => window.samples.filter((s) => s.touch).at(-1)?.touch,
          ),
        );
        throw error;
      });
  await gate("Gotowy");
  await page.waitForFunction(
    () =>
      Number(
        document
          .querySelector("[data-xr-stats]")
          ?.textContent.match(/n=([0-9]+)/)?.[1],
      ) >= 120,
    null,
    { timeout: 25000 },
  );
  const baseline = await page.evaluate(async () => {
    const [tx, rx] = window.peers;
    const inbound = [...(await rx.getStats()).values()].find(
      (s) => s.type === "inbound-rtp" && s.kind === "video",
    );
    return {
      decoded: inbound?.framesDecoded,
      servers: window.peers.flatMap((p) => p.getConfiguration().iceServers),
      states: [tx.connectionState, rx.connectionState],
      summary: document.querySelector("[data-xr-stats]").textContent,
    };
  });
  assert.deepEqual(baseline.states, ["connected", "connected"]);
  assert.deepEqual(baseline.servers, []);
  assert(baseline.decoded >= 120);
  console.log("WebRTC baseline", baseline);

  // Pivot with the left stick centered. A pivot alone is not a dual-stick sample.
  await page.keyboard.down("u");
  await gate("Przyspieszenie aktywne");
  await page.keyboard.down("ArrowLeft");
  await gate("Ruch wirtualny");
  await page.waitForTimeout(600);
  assert(receiver.moving());
  assert.match(
    await page.locator("[data-xr-stats]").innerText(),
    /Oba drążki z obrazem: 0/,
  );
  await page.keyboard.down("q");
  await gate("STOP · hamulec");
  await page.keyboard.up("q");
  await gate("STOP · puść spusty");
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("u");
  await gate("Gotowy");
  assert(!receiver.moving());
  console.log("3J: gas alone idle, pivot, brake override, neutral reset");
  // Check real XR input routing, simulated responses and profile constraints.
  const key = (key) => page.keyboard.press(key, { delay: 150 });
  const preview = (label) =>
    page
      .locator("[data-xr-preview]")
      .filter({ hasText: label })
      .waitFor({ timeout: 4000 });
  await preview("Bez żądania");
  await page.keyboard.down("ArrowUp");
  await preview("/pose · head");
  await page.keyboard.up("ArrowUp");
  await preview("Bez żądania");
  await page.keyboard.down("u");
  await page.keyboard.down("w");
  await preview("/movements · forward");
  await preview("202 · queued");
  await key("c");
  await gate("Ruch wirtualny");
  await page.keyboard.down("q");
  await preview("/stop");
  await page.keyboard.up("w");
  await page.keyboard.up("u");
  await page.keyboard.up("q");
  await gate("Gotowy");
  const changeProfile = async (id) => {
    await key("c");
    await gate("wybór profilu");
    await page.keyboard.down("u");
    await key("w");
    await page.keyboard.up("u");
    assert(!receiver.moving());
    await key("d");
    await key("c");
    await page
      .locator('[data-xr-profile="' + id + '"]')
      .waitFor({ timeout: 4000 });
    await gate("Gotowy");
  };
  await changeProfile("rider");
  await page.keyboard.down("u");
  await page.keyboard.down("ArrowRight");
  await preview("right in_place");
  await preview("ACK demo · executed");
  await page.keyboard.down("q");
  await preview("/control · stop");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.up("u");
  await page.keyboard.up("q");
  await gate("Gotowy");
  await changeProfile("sim");
  assert.equal(await page.locator("[data-xr-preview]").count(), 0);
  assert.equal(mediaRequests.length, beforeTraining);
  console.log(
    "3L + 4A: Loona, Rider-Pi and free practice, locked selection, mock responses",
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (const kind of ["pause", "disconnect", "pause", "disconnect"]) {
    await gate("Gotowy");
    await page.keyboard.down("u");
    await page.keyboard.down("w");
    await gate("Ruch wirtualny");
    assert(receiver.moving());
    const priorDrops = dropped;
    if (kind === "pause") {
      const paused = new Promise((resolve) =>
        cdp.once("Debugger.paused", resolve),
      );
      await cdp.send("Debugger.pause");
      await paused;
    } else disconnected = true;
    const start = performance.now();
    try {
      assert(receiver.moving());
      while (receiver.moving() && performance.now() - start < 1000)
        await sleep(5);
      const stopped = performance.now();
      assert(!receiver.moving());
      assert(stopped - lastMove < 450);
      await sleep(200);
      assert(!receiver.moving());
      if (kind === "disconnect") assert(dropped > priorDrops);
      console.log("Independent STOP", {
        kind,
        afterFault: Math.round(stopped - start),
        afterLastMove: Math.round(stopped - lastMove),
      });
    } finally {
      if (kind === "pause") await cdp.send("Debugger.resume");
      disconnected = false;
    }
    await gate("STOP · puść spusty");
    await sleep(150);
    assert(!receiver.moving(), "held controls must not restart output");
    await page.keyboard.up("w");
    await page.keyboard.up("u");
    await gate("Gotowy");
  }
  await cdp.detach();
  // Browser clock throughout. Time to visible STOP includes XR and React scheduling.
  for (const kind of [
    "freeze",
    "detach",
    "freeze",
    "detach",
    "freeze",
    "detach",
  ]) {
    await gate("Gotowy");
    await page.keyboard.down("u");
    await page.keyboard.down("w");
    await gate("Ruch wirtualny");
    const timing = await page.evaluate(async (kind) => {
      const output = document.querySelector("[data-xr-gate]");
      const sender = window.peers[0].getSenders()[0];
      const track = sender.track;
      const key = (type) =>
        window.dispatchEvent(new KeyboardEvent(type, { code: "Digit1" }));
      const change = (match) =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            observer.disconnect();
            reject(Error("gate timeout " + output.textContent));
          }, 4000);
          const observer = new MutationObserver(() => {
            if (!output.textContent.includes(match)) return;
            clearTimeout(timeout);
            observer.disconnect();
            resolve(performance.now());
          });
          observer.observe(output, {
            subtree: true,
            childList: true,
            characterData: true,
          });
        });
      const stop = change("obraz zatrzymany");
      const start = performance.now();
      if (kind === "detach") await sender.replaceTrack(null);
      else key("keydown");
      const stopped = await stop;
      const locked = change("STOP · puść spusty");
      const resume = performance.now();
      if (kind === "detach") await sender.replaceTrack(track);
      else key("keyup");
      const recovered = await locked;
      return {
        kind,
        stopMs: Math.round(stopped - start),
        recoveryMs: Math.round(recovered - resume),
      };
    }, kind);
    console.log("Loss", timing);
    assert(timing.stopMs > 0 && timing.stopMs < 1000);
    await page.keyboard.up("w");
    await page.keyboard.up("u");
  }
  for (const [key, reason] of [
    ["1", "obraz zatrzymany"],
    ["2", "brak kontrolera"],
    ["3", "brak połączenia"],
    ["b", "przycisk"],
    ["q", "hamulec"],
  ]) {
    await gate("Gotowy");
    await page.keyboard.down("u");
    await page.keyboard.down("w");
    await gate("Ruch wirtualny");
    if (key === "1") {
      await page.keyboard.down("ArrowRight");
      await page
        .locator("[data-xr-stats]")
        .filter({ hasText: /Oba drążki z obrazem: [1-9]/ })
        .waitFor({ timeout: 5000 });
      await page.keyboard.up("ArrowRight");
    }
    await page.keyboard.down(key);
    await gate(reason);
    await page.keyboard.up(key);
    await gate("STOP · puść spusty");
    await page.keyboard.up("w");
    await page.keyboard.up("u");
  }
  await gate("Gotowy");
  await page.keyboard.press("Escape", { delay: 120 });
  await page.waitForFunction(() => navigator.xr === window.originalXR);
  assert.equal(
    await page.evaluate(() =>
      window.samples.some((s) => s.emulated && s.video),
    ),
    false,
  );
  assert.equal(mediaRequests.length, beforeTraining);
  const result = await page.evaluate(() => ({
    report: localStorage.getItem("venom.xr.last.v1"),
    track: window.trainingTrack.readyState,
    states: window.peers.map((p) => p.connectionState),
    leak: window.samples.some(
      (s) => s.emulated && (s.frames || s.combined || s.signal & 4),
    ),
  }));
  assert.equal(result.track, "ended");
  assert.deepEqual(result.states, ["closed", "closed"]);
  assert.equal(result.leak, false);
  assert.match(
    result.report,
    /Tor offline · Klatki: [1-9].*Oba Touch z obrazem: [1-9].*Oba drążki z obrazem: [1-9]/,
  );
  console.log(result.report);
  console.log(
    "Safety drill passed: frozen frames, lost Touch, link loss, B and restart lock.",
  );
  await page.getByRole("button", {name: "Autotest offline"}).click();
  await page.waitForFunction(() => window.samples.some(s => s.trial?.auto && s.event === "end"), null, {timeout: 35000});
  const trial = await page.evaluate(() => window.samples.filter(s=>s.trial?.auto));
  const final = trial.at(-1);
  console.log("Autotest", final.trial, final.training, [...new Set(trial.map(s=>s.touch.status))]);
  assert.equal(final.trial.passed, 8);
  assert(final.resume?.replies > 0 && final.resume.renderMax > 0 && final.resume.videoMax > 0);
  const {emulated: _emulated, ...payload} = final;
  const timed = moves => ({...payload, resume: {...payload.resume, moves}});
  const row = [1, 70, 10, 20, 10, 10, 30];
  assert(valid(timed([row])));
  assert(!valid(timed([row.slice(1)])));
  assert(!valid(timed([[...row.slice(1), -1]])));
  assert(!valid(timed(Array(6).fill(row))));
  assert(!valid({...timed([row]), trial: {auto: false, passed: 8}}));
  assert(!valid({...payload, event: "sample"}));
  assert(!valid({...payload, resume: {...payload.resume, token: "invalid"}}));
  assert(!valid({...payload, resume: {...payload.resume, expired: 9, events: []}}));
  assert(trial.every(({emulated, ...s}) => emulated && valid(s) && !s.video && s.training));
  assert(trial.some(s=>s.touch.status === "STOP · hamulec"));
  assert(trial.some(s=>s.touch.status === "STOP · puść spusty i wycentruj drążki"));
  assert(final.training.hidden && final.training.afterDual && final.training.dual > final.training.afterDual);
  assert.equal(mediaRequests.length, beforeTraining);
  await page.waitForFunction(() => navigator.xr === window.originalXR);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, [
    "http://localhost:3300/xr",
    "http://localhost:3300/xr",
  ]);
  // Exercise the gesture-driven UI in IWER. These samples stay in memory
  // and must never be treated as evidence from physical Touch controllers.
  const touchURL = "http://localhost:3300/xr?training=1#touch";
  async function loadTraining(url) {
    await page.goto(url);
    await page.addScriptTag({
      content: await bundle(`
        import {XRDevice,metaQuest3} from "iwer";
        window.device = new XRDevice(metaQuest3);
        window.device.installRuntime({forceInstall:true});
        window.positions = window.labels = new Map();
        const original = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(text,x,...args) {
          window.positions.set(text,x);
          return original.call(this,text,x,...args);
        };
      `),
    });
    await page.addScriptTag({ content: panelBundle });
  }
  await loadTraining("http://127.0.0.1:3300/xr?training=1#bench");
  await page.getByRole("button", {name:/F8/}).waitFor();
  await page.waitForFunction(() => window.samples.some(s => s.stage === "ready"));
  await page.keyboard.press("F8");
  await page.waitForFunction(() => window.samples.some(s => s.event === "end"), null, {timeout: 35000});
  const bench = await page.evaluate(() => window.samples.find(s => s.event === "end"));
  assert.deepEqual(bench.trial, {auto:true, passed:8});
  assert(bench.emulated && bench.training.afterDual && bench.resume?.replies);
  assert.equal(mediaRequests.length, beforeTraining);
  console.log("5I offline", bench.trial);
  await loadTraining(touchURL);
  const guide = page.getByRole("button", { name: /Test Touch na HUD/ });
  await guide.waitFor();
  assert.equal(await guide.getAttribute("aria-pressed"), "true");
  await page.getByText(/fizyczne kontrolery Touch na wirtualnym torze/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Autotest offline" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Loona · panel sterowania" }).count(), 0);
  await page.getByText("Wejdź do VR", { exact: true }).click();
  const step = n => page.waitForFunction(
    value => window.samples.findLast(s => s.trial)?.trial.passed === value, n,
  );
  const brake = value => page.evaluate(
    v => window.device.controllers.left.updateButtonValue("trigger", v), value,
  );
  await step(1);
  await page.waitForFunction(() =>
    window.positions.get("LEWY   X / Y") < window.positions.get("PRAWY   A / B") &&
    window.positions.get("○ Drążek ↑") < window.positions.get("○ Trzymaj spust")
  );
  await sticks(1);
  await step(2);
  await brake(1);
  await step(3);
  await brake(0);
  await step(4);
  await sticks(0);
  await step(5);
  await page.evaluate(() => window.device.updateVisibilityState("hidden"));
  await page.waitForFunction(() => window.samples.some(s => s.event === "hidden"));
  await page.evaluate(() => window.device.updateVisibilityState("visible"));
  await step(7);
  await sticks(1);
  await step(8);
  await page.evaluate(() => window.device.controllers.left.updateButtonValue("x-button", 1));
  await page.waitForFunction(() => window.samples.some(s => s.event === "end"));
  const guided = await page.evaluate(() => window.samples.find(s => s.event === "end"));
  assert.deepEqual(guided.trial, { auto: false, passed: 8 });
  assert(valid(guided) && guided.training.afterDual && guided.resume?.replies);
  assert.equal(mediaRequests.length, beforeTraining);
  assert.deepEqual(errors, []);
  console.log("5E guided UI (synthetic only)", guided.trial, guided.training);
  console.log(
    "VR entered, both Touch controllers detected, simulation moved, X exited. Telemetry saved. Camera failure simulated offline. Zero physical commands.",
  );
} finally {
  await browser.close();
}
