import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

// Same WebXR animation-frame APIs and controller select events as a headset,
// backed by IWER with an explicit synthetic room fixture instead of hardware.
async function bundle(contents) {
  const { outputFiles } = await build({
    stdin: { contents, loader: "tsx", resolveDir: process.cwd() },
    nodePaths: ["build/qa/node_modules"], bundle: true, jsx: "automatic", write: false,
  });
  return outputFiles[0].text;
}

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ acceptDownloads: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto("http://127.0.0.1:47123/xr?quest=1");
  await page.addScriptTag({ content: await bundle(`
    import { XRDevice, metaQuest3, NativePlane, NativeMesh } from "iwer";
    window.device = new XRDevice(metaQuest3);
    window.device.installRuntime({ forceInstall: true });
    const translation = new XRRigidTransform({ x: 2, y: 1, z: -3 });
    window.device.installSEM(class {
      environmentCanvas = document.createElement("canvas");
      trackedPlanes = new Set([new NativePlane(translation, [
        new DOMPointReadOnly(0, 0, 0), new DOMPointReadOnly(1, 0, 0), new DOMPointReadOnly(1, 0, 1), new DOMPointReadOnly(0, 0, 1), new DOMPointReadOnly(0, 0, 0)
      ], "floor")]);
      trackedMeshes = new Set([new NativeMesh(translation,
        Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), Uint32Array.of(0, 1, 2), "wall")]);
      constructor() { window.sceneApi = this; }
      render() {}
    });
    // IWER marks all XRSpace records emulated. The synthetic SEM fixture
    // represents available object tracking for this successful-path test.
    const getPose = XRFrame.prototype.getPose;
    XRFrame.prototype.getPose = function(space, base) {
      const pose = getPose.call(this, space, base);
      if (pose) Object.defineProperty(pose, "emulatedPosition", { value: false });
      return pose;
    };
    const getViewerPose = XRFrame.prototype.getViewerPose;
    window.trackingLost = false;
    window.trackingLimited = false;
    XRFrame.prototype.getViewerPose = function(space) {
      const pose = window.trackingLost ? null : getViewerPose.call(this, space);
      if (pose) Object.defineProperty(pose, "emulatedPosition", { value: window.trackingLimited });
      return pose;
    };
    window.hudText = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
      if (this.canvas.width === 1200 && this.canvas.height === 360) window.hudText.push(text);
      return fillText.call(this, text, ...args);
    };
    window.drawCount = 0;
    for (const name of ["drawElements", "drawArrays"]) {
      const draw = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function(...args) {
        window.drawCount++;
        return draw.apply(this, args);
      };
    }
    const request = navigator.xr.requestSession.bind(navigator.xr);
    navigator.xr.requestSession = async (...args) => {
      window.activeSession = await request(...args);
      return window.activeSession;
    };
  `) });
  await page.addScriptTag({ content: await bundle(`
    import {createRoot} from "react-dom/client";
    import XRPanel from "./web-next/panel";
    import { ScenePreview } from "./web-next/spatial-scene-preview";
    const setStale = ScenePreview.prototype.setStale;
    ScenePreview.prototype.setStale = function(stale) {
      setStale.call(this, stale);
      window.previewOpacity = this.planeMaterial.opacity;
    };
    const root = createRoot(document.querySelector("main"));
    window.mountXR = lang => {
      document.documentElement.lang = lang;
      root.render(<XRPanel key={lang} saveAction={async () => {}} />);
    };
    window.mountXR("pl");
  `) });
  await page.locator("[data-quest-spatial]").click();
  await page.locator('[data-spatial-capability="possible"]').waitFor();
  await page.locator("[data-spatial-start]").click();
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.waitForFunction(() => window.hudText.includes("Krok 1/3 · Pomieszczenie") && window.hudText.includes("Spust · utrwal pokój") && window.hudText.includes("A"));
  await page.waitForFunction(() => window.drawCount > 0);
  const previousDraws = await page.evaluate(() => {
    window.trackingLost = true;
    window.activeSession.dispatchEvent(new Event("select"));
    return window.drawCount;
  });
  await page.locator('[data-capture-stage="tracking"]').waitFor();
  await page.waitForFunction(previous => window.drawCount > previous, previousDraws);
  assert(await page.evaluate(() => window.hudText.includes("Spójrz na otoczenie, aby odzyskać pozycję.")));
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  await page.evaluate(() => {
    // A trigger pressed before a fresh preview must never capture a stale scene.
    window.activeSession.dispatchEvent(new Event("select"));
    window.trackingLost = false;
  });
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor().catch(async error => { console.log(await page.locator("[data-capture-stage]").textContent(), errors); throw error; });
  await page.waitForFunction(() => window.hudText.includes("Krok 2/3 · Oznaczanie przedmiotów") && window.hudText.includes("Chwyt · dodaj punkt") && window.hudText.includes("Spust · zakończ skan"));
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  const limitedHudStart = await page.evaluate(() => {
    window.trackingLimited = true;
    return window.hudText.length;
  });
  await page.waitForFunction(start => window.hudText.slice(start).includes("Odzyskaj pozycję, aby dodać punkt."), limitedHudStart);
  const restoredHudStart = await page.evaluate(() => {
    window.trackingLimited = false;
    return window.hudText.length;
  });
  await page.waitForFunction(start => window.hudText.slice(start).includes("Chwyt · dodaj punkt"), restoredHudStart);
  // Loss before a pause must not leave the frozen snapshot stale after tracking resumes.
  await page.evaluate(() => { window.trackingLost = true; });
  await page.locator('[data-capture-stage="tracking"]').waitFor();
  await page.waitForFunction(() => window.previewOpacity === 0.22);
  await page.evaluate(() => window.device.controllers.right.updateButtonValue("a-button", 1));
  await page.locator('[data-capture-stage="paused"]').waitFor();
  const pausedDraws = await page.evaluate(() => {
    window.device.controllers.right.updateButtonValue("a-button", 0);
    window.trackingLost = false;
    return window.drawCount;
  });
  await page.waitForFunction(count => window.drawCount > count, pausedDraws);
  await page.evaluate(() => window.device.controllers.right.updateButtonValue("a-button", 1));
  await page.locator('[data-capture-stage="captured"]').waitFor();
  await page.waitForFunction(() => window.previewOpacity === 1);
  await page.waitForFunction(() => window.hudText.includes("A · wznów") && window.hudText.at(-1).includes("anulować"));
  await page.evaluate(() => window.device.controllers.right.updateButtonValue("a-button", 0));
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator("[data-spatial-files]").waitFor();
  assert.match(await page.locator('[aria-current="step"]').textContent(), /3\/3 · Zapis mapy/);

  async function getFile(name) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name }).click();
    const download = await downloadPromise;
    return { document: JSON.parse(await readFile(await download.path(), "utf8")), download };
  }
  const map = await getFile("Pobierz mapę JSON");
  const poses = await getFile("Pobierz pozycję headsetu");
  assert.equal(map.document.layers[0].semantic, "floor");
  // IWER local origin is at the initial viewer height (1.6 m).
  const rounded = map.document.layers[0].vertices.map(vertex => vertex.map(value => Math.round(value * 1000) / 1000));
  assert.deepEqual(rounded, [[2, -0.6, -3], [3, -0.6, -3], [3, -0.6, -2], [2, -0.6, -2]]);
  assert.equal(map.document.layers[1].semantic, "wall");
  assert.deepEqual(map.document.layers[1].triangles, [[0, 1, 2]]);
  assert.equal(map.document.status, "pending");
  assert.equal(poses.document.samples[0].pose_kind, "headset");
  assert.equal(poses.document.samples[0].frame_id, map.document.frame.id);
  if (process.env.XR_TEST_MAP_PATH) await map.download.saveAs(process.env.XR_TEST_MAP_PATH);
  if (process.env.XR_TEST_POSE_PATH) await poses.download.saveAs(process.env.XR_TEST_POSE_PATH);

  // Starting another session clears previous files; system exit discards even
  // a successful capture unless the operator explicitly finishes it.
  await page.locator("[data-spatial-start]").click();
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor().catch(async error => { console.log(await page.locator("[data-capture-stage]").textContent(), errors); throw error; });
  await page.evaluate(() => window.activeSession.end());
  await page.locator('[data-capture-stage="cancelled"]').waitFor();
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  // Empty scene uses an explicit two-grip confirmation and the actual session API.
  await page.evaluate(() => {
    window.originalPlanes = [...window.sceneApi.trackedPlanes];
    window.originalMeshes = [...window.sceneApi.trackedMeshes];
    window.sceneApi.trackedPlanes.clear();
    window.sceneApi.trackedMeshes.clear();
  });
  await page.locator("[data-spatial-start]").click();
  await page.locator('[data-capture-stage="empty"]').waitFor();
  await page.evaluate(() => {
    window.roomSetupCount = 0;
    window.activeSession.initiateRoomCapture = async () => {
      window.roomSetupCount++;
      window.originalPlanes.forEach(p => window.sceneApi.trackedPlanes.add(p));
      window.originalMeshes.forEach(p => window.sceneApi.trackedMeshes.add(p));
    };
    window.activeSession.dispatchEvent(new Event("squeeze"));
  });
  await page.locator('[data-capture-stage="setup-confirm"]').waitFor();
  assert.equal(await page.evaluate(() => window.roomSetupCount), 0);
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("squeeze")));
  await page.locator('[data-capture-stage="ready"]').waitFor();
  assert.equal(await page.evaluate(() => window.roomSetupCount), 1);
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor();
  await page.evaluate(() => window.activeSession.end());
  await page.locator('[data-capture-stage="cancelled"]').waitFor();
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  for (const [locale, entry, start, ready, hudStep, cancelled] of [
    ["en-GB", "Spatial map", "Start capture", "Press the trigger to capture the scene", "Step 1/3 · Room", "Session cancelled. No files to export."],
    ["de-DE", "Raumkarte", "Erfassung starten", "Trigger drücken, um die Szene zu erfassen", "Schritt 1/3 · Raum", "Sitzung abgebrochen. Keine Dateien zum Exportieren."],
  ]) {
    await page.evaluate(lang => window.mountXR(lang), locale);
    await page.getByRole("button", { name: entry }).click();
    await page.locator('[data-spatial-capability="possible"]').waitFor();
    await page.getByRole("button", { name: start }).click();
    await page.locator('[data-capture-stage="ready"]').waitFor();
    assert.equal(await page.locator('[data-capture-stage="ready"]').textContent(), ready);
    await page.waitForFunction(text => window.hudText.includes(text), hudStep);
    await page.evaluate(() => window.activeSession.end());
    await page.locator('[data-capture-stage="cancelled"]').waitFor();
    assert.equal(await page.locator('[data-capture-stage="cancelled"]').textContent(), cancelled);
  }
  assert(requests.every(url => ["/api/vision/v1/scans/quest-pairing/request", "/api/vision/v1/taxonomy"].includes(new URL(url).pathname)), JSON.stringify([...new Set(requests)]));
  assert.deepEqual(errors, []);
  console.log("Quest scene WebXR: real frame adapters, explicit select/finish, downloadable map and headset pose, cancellation, offline capture");
  // A paired Vision operator session receives the exact downloaded geometry.
  const chunks = [];
  let progress = null;
  let committed = null;
  let commitWrites = 0;
  let published = false;
  let interrupted = false;
  let pollAttempts = 0;
  let claim;
  const transferToken = "smx2_" + "a".repeat(43);
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  await page.unroute("**/*");
  await page.route("**/api/vision/v1/scans/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/quest-pairing/request")) {
      assert.equal(request.headers().authorization, undefined);
      const body = request.postDataJSON();
      assert.equal(body.device, "web");
      assert.match(body.claim, /^[a-f0-9]{64}$/);
      claim = body.claim;
      return route.fulfill({ json: { request_id: "b".repeat(32), expires_ms: Date.now() + 60000 } });
    }
    if (url.pathname.endsWith("/quest-pairing/poll")) {
      assert.equal(request.headers().authorization, undefined);
      assert.deepEqual(request.postDataJSON(), {request_id: "b".repeat(32), claim});
      if (++pollAttempts === 1) return route.fulfill({status: 503, json: {detail: "unavailable"}});
      return route.fulfill({ json: { status: "approved", session_id: "fixture-session", token: transferToken } });
    }
    assert.equal(url.searchParams.get("source"),"quest");
    assert.equal(url.searchParams.has("token"),false);
    assert.equal(request.headers().authorization,"Bearer " + transferToken);
    assert.match(url.pathname,/^\/api\/vision\/v1\/scans\/fixture-session\//);
    const action = url.pathname.split("/").at(-1);
    if (action === "progress") {
      const body = request.postDataJSON();
      assert.equal(body.seq,progress ? progress.seq+1 : 0);
      progress = body;
    } else if (action === "chunks") {
      const seq = Number(url.searchParams.get("seq"));
      const part = request.postDataBuffer();
      assert.equal(request.headers()["x-chunk-sha256"],digest(part));
      if (seq < chunks.length) assert(chunks[seq].equals(part));
      else { assert.equal(seq,chunks.length); chunks.push(part); }
      if (!interrupted) { interrupted = true; return route.abort("connectionreset"); }
    } else if (action === "commit") {
      const body = request.postDataJSON();
      assert.equal(body.sha256,digest(Buffer.concat(chunks)));
      committed = body.sha256;
      commitWrites++;
    }
    await route.fulfill({ contentType:"application/json", body:JSON.stringify({
      session_id:"fixture-session",source:"quest",session_status:published?"finished":"open",status:published?"published":committed?"ready":"waiting",
      progress,transfer:{next_seq:chunks.length,received_bytes:chunks.reduce((n,chunk)=>n+chunk.length,0),
        committed_sha256:committed,chunk_count:committed?chunks.length:null,format:committed?"map":null},
      map:committed?{map_id:"scan-fixture-session-quest",revision:"staged"}:null,
    })});
  });
  await page.evaluate(() => {
    history.replaceState(null,"","/xr?quest=1&session=fixture-session");
    window.mountXR("pl");
  });
  await page.locator("[data-spatial-start]").waitFor();
  assert.equal(await page.locator("[data-scan-token]").isVisible(), false);
  await page.locator("[data-spatial-start]").click();
  await page.locator("[data-pairing-code]").waitFor();
  assert.equal(await page.locator("[data-pairing-code]").textContent(), "BBBBBBBB");
  await page.locator('[data-scan-connection="paired"]').waitFor();
  assert.equal(pollAttempts, 2);
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-scan-connection="network"]').waitFor();
  await page.locator("[data-scan-upload]").click();
  await page.locator('[data-scan-connection="pending"]').waitFor();
  assert.equal(commitWrites,1);
  assert.equal(await page.locator("[data-receipt-session]").textContent(),"fixture-session");
  assert.equal(await page.locator("[data-receipt-map]").textContent(),"scan-fixture-session-quest");
  assert.equal(await page.locator("[data-receipt-revision]").textContent(),"staged");
  assert.equal(await page.locator("[data-receipt-path]").textContent(),"/vision?map=scan-fixture-session-quest&revision=staged");
  const stagedMap = await getFile("Pobierz mapę JSON");
  assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()),stagedMap.document);
  assert.equal(progress.frame_id,stagedMap.document.frame.id);
  assert.equal(progress.clock_id,"webxr-frame-monotonic");
  assert.equal(progress.pose.kind,"headset");
  await page.evaluate(() => window.mountXR("en"));
  await page.locator("details").filter({has: page.locator("[data-scan-token]")}).locator("summary").click();
  await page.locator("[data-scan-token]").fill(transferToken);
  await page.locator("[data-scan-pair]").click();
  await page.locator('[data-scan-connection="pending"]').waitFor();
  assert.equal(await page.locator("[data-receipt-map]").textContent(),"scan-fixture-session-quest");
  assert.equal(await page.locator("[data-scan-token]").inputValue(),"");
  assert.equal(commitWrites,1);
  published = true;
  await page.evaluate(() => window.mountXR("de"));
  await page.locator("details").filter({has: page.locator("[data-scan-token]")}).locator("summary").click();
  await page.locator("[data-scan-token]").fill(transferToken);
  await page.locator("[data-scan-pair]").click();
  await page.locator('[data-scan-connection="published"]').waitFor();
  assert.equal(await page.getByRole("link",{name:"Karte in Vision öffnen"}).getAttribute("href"),"/vision?map=scan-fixture-session-quest&revision=staged");
  assert.equal(commitWrites,1);
  assert.deepEqual(errors,[]);
  console.log("Quest Vision transfer: automatic pairing and recovery, local pose, interrupted upload, hash retry, commit and pending readback");

} finally {
  await browser.close();
}
