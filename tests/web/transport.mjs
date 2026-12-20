// Opt-in against the local Venom web server. Only the supervision call reaches it.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { valid } from "../../web-next/records.mjs";
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 960, height: 600 },
    serviceWorkers: "block",
  });
  const root = "http://127.0.0.1:3300",
    rows = [];
  let late = 0,
    overlap = 0,
    move = 0,
    blocked = 0;
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (url.origin === root) {
      if (
        req.method() === "GET" &&
        (path === "/xr" || path.startsWith("/_next/"))
      )
        return route.continue();
      if (req.method() === "POST" && path === "/xr/telemetry") {
        const row = req.postDataJSON();
        if (row.event) {
          rows.push(row);
          if (row.event === "sample" && row.trial?.passed === 7) {
            late++;
            await new Promise((resolve) => setTimeout(resolve, 200));
            late--;
          }
        }
        return route.fulfill({ status: 204 });
      }
      if (path === "/xr/supervision" && req.method() === "POST") {
        const pulse = req.postDataJSON();
        if (pulse?.intent === "move") {
          move++;
          if (late) overlap++;
        }
        return route.continue();
      }
    }
    if (path.includes("loona") || path.includes("rider")) blocked++;
    return route.abort();
  });
  await page.goto(root + "/xr?training=1#autotest=long-touch", {
    waitUntil: "domcontentloaded",
  });
  await page.getByText("Quest · automatyczny test USB").waitFor();
  await page.waitForFunction(
    () => Number(document.querySelector("output")?.value) < 120,
  );
  for (let i = 0; i < 165 && !rows.some((r) => r.event === "end"); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (i % 30 === 10)
      console.log(i, rows.length, rows.at(-1)?.trial, move, overlap);
  }
  const last = rows.at(-1);
  console.log(
    "PC",
    rows.length,
    move,
    overlap,
    blocked,
    last?.event,
    last?.elapsedMs,
    last?.trial,
    last?.training,
    last?.resume,
  );
  assert.ok(
    rows.every(
      ({ emulated, ...r }) =>
        emulated && valid(r) && !r.video && r.training.robot === "sim",
    ),
  );
  assert.equal(last.event, "end");
  assert.equal(last.trial.passed, 8);
  assert.ok(last.elapsedMs >= 120000);
  assert.ok(overlap > 0);
  assert.equal(last.resume.expired, 0);
  assert.equal(blocked, 0);
  await page.waitForURL(/#touch$/);
  await page.getByText(/Quest · fizyczne kontrolery/).waitFor();
  await page.getByRole("checkbox", { name: /Test Touch na HUD/ }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Autotest offline" }).count(),
    0,
  );
  assert.equal(await page.getByText(/Quest · fizyczne kontrolery/).count(), 1);
} finally {
  await browser.close();
}
