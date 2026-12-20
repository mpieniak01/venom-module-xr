// Offline integration test. No network request reaches a robot or Venom.
import { valid, validEntry } from "../../scripts/telemetry.mjs";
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
  const entries = [];
  const records = [];
  await page.route("**/*", (route) => {
    if (route.request().url() === "http://localhost:3318/xr/entry") {
      entries.push(route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (route.request().url() === "http://localhost:3318/xr/telemetry") {
      records.push(route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    requests.push(route.request().url());
    return route.fulfill({
      contentType: "text/html",
      body: '<meta name="venom-xr-telemetry"><main></main>',
    });
  });
  await page.goto("http://localhost:3318/xr");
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
  await page.addScriptTag({
    content: await bundle(`
    import {createRoot} from "react-dom/client";
    import App from "./web-next/page";
    createRoot(document.querySelector("main")).render(<App/>);
  `),
  });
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
    () => window.labels.has("L  OK") && window.labels.has("R  OK"),
  );
  await page.waitForFunction(
    () =>
      window.labels.has("LEWY   ·   RUCH") &&
      window.labels.has("PRAWY   ·   EKRAN") &&
      window.labels.has("Lewy drążek • ruch"),
  );
  await page.evaluate(() => {
    window.device.controllers.left.updateAxes("thumbstick", 0, -1);
  });
  await page.waitForFunction(() => window.labels.has("●   RUCH WIRTUALNY"));
  await page.evaluate(() => {
    window.labels.clear();
    window.device.controllers.left.updateAxes("thumbstick", 0, 0);
    window.device.controllers.right.updateButtonValue("trigger", 1);
  });
  await page.waitForFunction(
    () =>
      window.labels.has("■   POSTÓJ") &&
      window.labels.has("Spust · bez funkcji"),
  );
  await page.evaluate(() => {
    window.labels.clear();
    window.device.controllers.right.updateButtonValue("b-button", 1);
    window.device.controllers.right.updateAxes("thumbstick", 1, 0);
  });
  await page.waitForFunction(() => window.labels.has("■   POSTÓJ"));
  await page.evaluate(() =>
    window.device.controllers.right.updateButtonValue("b-button", 0),
  );
  await page.waitForFunction(() =>
    Array.from(window.labels).some((l) => l.endsWith(" m") && l !== "2.45 m"),
  );
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/xr/telemetry") &&
      r.request().postDataJSON().event === "end",
  );
  await page.evaluate(() =>
    window.device.controllers.left.updateButtonValue("x-button", 1),
  );
  await page.getByText("Wejdź do VR", { exact: true }).waitFor();
  await page
    .getByText(
      /Oba Touch ✓.*Obraz —.*Obraz i Touch razem —.*Ruch znacznika ✓.*Przycisk B ✓/,
    )
    .waitFor();
  assert.equal((await saved).status(), 204);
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
  await page.reload();
  assert.match(
    await page.evaluate(() => localStorage.getItem("venom.xr.last.v1")),
    /zakończona.*Oba Touch ✓/,
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, [
    "http://localhost:3318/xr",
    "http://localhost:3318/xr",
  ]);
  console.log(
    "VR entered, both Touch controllers detected, simulation moved, X exited. Telemetry saved. Zero robot API calls.",
  );
} finally {
  await browser.close();
}
