import assert from "node:assert/strict";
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
        new DOMPointReadOnly(0, 0, 0), new DOMPointReadOnly(1, 0, 0), new DOMPointReadOnly(0, 0, 1)
      ], "floor")]);
      trackedMeshes = new Set([new NativeMesh(translation,
        Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0), Uint32Array.of(0, 1, 2), "wall")]);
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
    const request = navigator.xr.requestSession.bind(navigator.xr);
    navigator.xr.requestSession = async (...args) => {
      window.activeSession = await request(...args);
      return window.activeSession;
    };
  `) });
  await page.addScriptTag({ content: await bundle(`
    import {createRoot} from "react-dom/client";
    import XRPanel from "./web-next/panel";
    createRoot(document.querySelector("main")).render(<XRPanel saveAction={async () => {}} />);
  `) });
  await page.locator("[data-quest-spatial]").click();
  await page.locator('[data-spatial-capability="possible"]').waitFor();
  await page.locator("[data-spatial-start]").click();
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor().catch(async error => { console.log(await page.locator("[data-capture-stage]").textContent(), errors); throw error; });
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator("[data-spatial-files]").waitFor();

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
  assert.deepEqual(rounded, [[2, -0.6, -3], [3, -0.6, -3], [2, -0.6, -2]]);
  assert.equal(map.document.layers[1].semantic, "wall");
  assert.deepEqual(map.document.layers[1].triangles, [[0, 1, 2]]);
  assert.equal(map.document.status, "pending");
  assert.equal(poses.document.samples[0].pose_kind, "headset");
  assert.equal(poses.document.samples[0].frame_id, map.document.frame.id);
  if (process.env.XR_TEST_MAP_PATH) await map.download.saveAs(process.env.XR_TEST_MAP_PATH);

  // Starting another session clears previous files; system exit discards even
  // a successful capture unless the operator explicitly finishes it.
  await page.locator("[data-spatial-start]").click();
  await page.locator('[data-capture-stage="ready"]').waitFor();
  await page.evaluate(() => window.activeSession.dispatchEvent(new Event("select")));
  await page.locator('[data-capture-stage="captured"]').waitFor().catch(async error => { console.log(await page.locator("[data-capture-stage]").textContent(), errors); throw error; });
  await page.evaluate(() => window.activeSession.end());
  await page.locator('[data-capture-stage="cancelled"]').waitFor();
  assert.equal(await page.locator("[data-spatial-files]").count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log("Quest scene WebXR: real frame adapters, explicit select/finish, downloadable map and headset pose, cancellation, no network");
} finally {
  await browser.close();
}
