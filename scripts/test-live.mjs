// Opt-in local integration test. Never run as part of CI.
import { createRequire } from "node:module";
import { optical, faults } from "./live-extended.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDashboardRead, liveRequestAllowed } from "./policy.mjs";

import { readLoona } from "./loona-state.mjs";
import { installProbe, measure } from "./live-metrics.mjs";

const endurance = process.argv.length === 4 && process.argv[3] === "--endurance";
const shadow = endurance || (process.argv.length === 4 && process.argv[3] === "--shadow");
const extended = process.argv.length === 4 && process.argv[3] === "--optical";
const timing =
  endurance || extended || (process.argv.length === 4 && process.argv[3] === "--measure");
if (
  (!timing && !shadow && process.argv.length !== 3) ||
  process.argv[2] !== "--camera-only"
) {
  console.error(
    "Wymagana osobno uzgodniona próba kamery z opcją --camera-only.",
  );
  process.exit(2);
}

const origin = "http://localhost:3300";
const dir =
  process.env.VENOM_XR_STATE_DIR || join(homedir(), ".local/state/venom-xr");
const report = {
  phase: endurance ? "5P" : shadow ? "5N/5O" : extended ? "4C.1/4E" : timing ? "4C" : "4B",
  started: new Date().toISOString(),
  steps: [],
  blocked: 0,
  blockedDashboardReads: {},
  ok: false,
};
async function state() {
  const [s, r] = await Promise.all([readLoona("status"), readLoona("reservation")]);
  return {
    phase: s.phase,
    mode: s.mode,
    busy: s.busy,
    drive: s.drive_state,
    reserved: r.phase,
    generation: r.generation,
    media: !!s.media,
    program: r.program_running,
    displaying: r.displaying,
  };
}
async function run() {
  report.before = await state();
  const s = report.before;
  assert(
    s.phase === "active" &&
      s.mode === 1000 &&
      !s.busy &&
      s.drive === "stop_sent" &&
      s.reserved === "reserved" &&
      !s.media &&
      !s.program &&
      !s.displaying,
    "Wymagana zatrzymana Loona z rezerwacją i wolną kamerą",
  );
  report.preflightPassed = true;
  const browser = await chromium.launch({
    headless: !extended,
    channel: process.platform === "win32" ? "chrome" : undefined,
    args: extended
      ? [
          "--start-maximized",
          "--disable-backgrounding-occluded-windows",
          "--disable-renderer-backgrounding",
        ]
      : ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      viewport: extended ? null : { width: 1100, height: 760 },
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    if (endurance) {
      // No media IDs, request contents, ICE addresses or camera frames in the report.
      const issues = report.mediaIssues = [];
      const record = (request, status) => {
        const url = new URL(request.url());
        if (issues.length >= 16 || url.origin !== origin ||
            !url.pathname.startsWith("/api/loona/v1/media")) return;
        const endpoint = url.pathname.endsWith("/events") ? "events" :
          url.pathname.endsWith("/frame") ? "frame" : "media";
        issues.push({ at: new Date().toISOString(), endpoint, status });
      };
      page.on("requestfailed", (req) => record(req, "failed"));
      page.on("response", (response) => {
        if (!response.ok()) record(response.request(), response.status());
      });
      page.on("request", (req) => {
        if (req.url() !== origin + "/xr/telemetry" || req.method() !== "POST") return;
        const row = req.postDataJSON();
        if (row?.emulated && row.event === "start") report.session ??= row.id;
      });
    }
    page.on("response", (response) => {
      if (response.url() === origin + "/xr/supervision" && response.ok())
        report.grants = (report.grants ?? 0) + 1;
    });
    page.on("pageerror", (e) => errors.push(e.name));
    await page.context().route("**/*", (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin !== origin) return route.abort();
      if (
        !liveRequestAllowed(
          req.method(),
          u.pathname,
          u.search,
          !!req.headers()["next-action"],
        )
      ) {
        if (isDashboardRead(req.method(), u.pathname)) {
          const counts = report.blockedDashboardReads;
          counts[u.pathname] = (counts[u.pathname] ?? 0) + 1;
        } else if (u.pathname.startsWith("/api/")) report.blocked++;
        return route.abort();
      }
      return route.continue();
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const enter = page.getByRole("button", { name: /^(Symulacja · )?Uruchom emulator Quest 3$/ });
    const close = button("Zamknij podgląd");
    const delivered = () =>
      page.locator("video").evaluate((v) => {
        const q = v.getVideoPlaybackQuality();
        return q.totalVideoFrames - q.droppedVideoFrames;
      });
    const advance = async (count) => {
      const start = await delivered();
      await page.waitForFunction(
        ({ start, count }) => {
          const v = document.querySelector("video"),
            q = v.getVideoPlaybackQuality();
          return (
            !v.paused &&
            v.readyState >= 2 &&
            v.videoWidth > 0 &&
            q.totalVideoFrames - q.droppedVideoFrames >= start + count
          );
        },
        { start, count },
        { timeout: 6500 },
      );
      return (await delivered()) - start;
    };
    const pad = (side, selector) =>
      page.locator('[data-pad="' + side + '"] ' + selector);
    const axis = (side, xy) => pad(side, '[data-axes="' + xy + '"]');
    const control = (side, id, value) =>
      pad(side, '[data-control="' + id + '"][data-value="' + value + '"]');
    async function scenario(name, keys, checks) {
      try {
        for (const key of keys) await page.keyboard.down(key);
        for (const check of checks) await check.waitFor({ timeout: 3000 });
        const frames = await advance(shadow && name === "dual-100" ? 12 : 6);
        for (const check of checks) assert(await check.isVisible(), name);
        report.steps.push({ name, frames });
      } finally {
        for (const key of keys.toReversed()) await page.keyboard.up(key);
      }
    }
    if (timing) await page.addInitScript(installProbe);
    await page.goto(origin + "/xr");
    await button("Loona · panel sterowania").waitFor();
    try {
      if (timing) await page.evaluate(() => window.phase4.arm());
      const opening = page.waitForResponse(
        (r) =>
          r.url() === origin + "/api/loona/v1/media" &&
          r.request().method() === "POST",
      );
      await button("Loona · panel sterowania").click();
      const responseMedia = await opening;
      report.mediaHTTP = responseMedia.status();
      if (report.mediaHTTP === 409) {
        report.mediaConflict = (await responseMedia.text()).includes(
          "nie potwierdzi",
        )
          ? "stop-unconfirmed"
          : "other";
      }
      assert(
        report.mediaHTTP >= 200 && report.mediaHTTP < 300,
        "Kamera HTTP " + report.mediaHTTP,
      );
      await advance(5);
      await page.locator('[data-xr-mode="simulation"]').click();
      if (shadow)
        await page.getByRole("button", { name: /Test zabezpieczeń/ }).click();
      if (extended) {
        report.optical = await optical(page);
        console.log("optical", report.optical);
      }
      await enter.click();
      await button("Wyjdź · Esc").waitFor();
      const idle = [axis("left", "0,0"), axis("right", "0,0")];
      const gate = page.locator("[data-xr-gate]");
      const ready = () => gate.filter({ hasText: /^Gotowy/ }).waitFor();
      const demo = (hasText) => page.locator("[data-xr-preview]").filter({ hasText });
      if (shadow) await ready();
      await scenario("neutral", [], idle);
      await scenario(
        "dual-100",
        ["u", "w", "ArrowRight"],
        [
          axis("left", "0,100"),
          axis("right", "100,0"),
          ...(shadow ? [demo("/movements · forward"), demo("202 · queued")] : []),
        ],
      );
      await scenario(
        "dual-50",
        ["Shift", "a", "ArrowUp", "q", "o"],
        [
          axis("left", "-50,0"),
          axis("right", "0,50"),
          control("left", "trigger", 50),
          ...(shadow ? [demo("/stop"), gate.filter({ hasText: "hamulec" })] : []),
          control("right", "squeeze", 50),
        ],
      );
      await scenario(
        "grip-trigger",
        ["e", "u"],
        [
          ...idle,
          control("left", "squeeze", 100),
          control("right", "trigger", 100),
        ],
      );
      await scenario(
        "stick-clicks",
        ["c", "m"],
        [
          control("left", "thumbstick", 100),
          control("right", "thumbstick", 100),
        ],
      );
      await scenario(
        "Y-A",
        ["y", "r"],
        [control("left", "y-button", 100), control("right", "a-button", 100)],
      );
      await scenario(
        "B-stop",
        ["w", "b"],
        [axis("left", "0,100"), control("right", "b-button", 100)],
      );
      await scenario("release", [], [...idle, control("right", "b-button", 0)]);
      if (endurance) {
        await ready();
        report.metrics = await measure(page, 180000, true);
        console.log("5P", report.metrics.durationMs, report.metrics.fps, report.metrics.cycles);
      } else if (timing)
        report.metrics = await measure(page, extended ? 120000 : 30000);
      if (extended) {
        console.log("stability", report.metrics.durationMs, report.metrics.fps);
        report.faults = await faults(page, advance);
      }
      if (shadow) {
        report.faults = [];
        await faults(page, advance, report.faults, demo("/stop"));
        await scenario("rearmed", ["u", "w"], [demo("/movements · forward")]);
        await ready();
        assert.equal(report.faults.length, 4);
        assert(report.grants > 0);
      }
      const saved = page
        .waitForResponse(
          (r) =>
            r.url() === origin + "/xr/telemetry" &&
            r.request().postData()?.includes('"event":"end"'),
        )
        .catch(() => null);
      await page.keyboard.down("x");
      await control("left", "x-button", 100).waitFor();
      await enter.waitFor();
      await page.keyboard.up("x");
      const response = await saved;
      assert(response?.ok(), "Brak potwierdzenia zapisu sesji");
      const end = response.request().postDataJSON();
      assert(end.emulated && end.event === "end");
      report.session = end.id;
      report.pageErrors = errors;
      assert.equal(errors.length, 0);
    } catch (error) {
      report.gate = await page.locator("[data-xr-gate]").allTextContents();
      report.preview = await page.locator("[data-xr-preview]").allTextContents();
      throw error;
    } finally {
      if (await button("Wyjdź · Esc").isVisible())
        await button("Wyjdź · Esc")
          .click()
          .catch(() => {});
      if (await close.isVisible()) {
        await close.click({ force: true });
        await delay(600);
      }
    }
  } finally {
    await browser.close();
  }
}

async function readEnd() {
  const dates = new Set([
    report.started.slice(0, 10),
    new Date().toISOString().slice(0, 10),
  ]);
  for (const day of dates) {
    const text = await readFile(join(dir, day + ".jsonl"), "utf8").catch(
      (e) => {
        if (e.code === "ENOENT") return "";
        throw e;
      },
    );
    for (const line of text.split("\n")) {
      if (!line.includes(report.session)) continue;
      const row = JSON.parse(line);
      if (row.id === report.session && row.event === "end") report.end = row;
    }
  }
}

try {
  try {
    await run();
  } finally {
    if (report.session) await readEnd();
  }
  const e = report.end;
  assert(
    e?.emulated &&
      e.video &&
      e.both &&
      e.combined &&
      e.stop &&
      e.movingWithVideo &&
      e.dualStickSamples >= 2,
    "Brak potwierdzenia równoczesności w telemetrii",
  );
  if (timing) {
    const m = report.metrics;
    assert(
      m.durationMs >= 30000 && m.callbacks > 1 && m.countersValid && m.total > m.dropped,
      "Brak pomiaru obrazu",
    );
    assert(
      Object.values(m.controls).every(
        (c) =>
          c.press.n > 0 && c.release.n > 0 && c.missed === 0 && c.fresh > 0,
      ),
      "Brak potwierdzenia wejścia Touch",
    );
  }
  if (extended) {
    assert(report.metrics.durationMs >= 120000);
    assert(
      report.optical.stimulusToDisplayMs.n >= 10,
      "Za mało zmian optycznych",
    );
    assert.equal(report.faults.length, 4);
  }
  if (endurance) {
    const m = report.metrics;
    assert(m.durationMs >= 180000 && m.stableStream && m.stalls300 === 0 && m.freezes === 0, "Brak 180 s ciągłej sesji WebRTC");
    assert(Object.values(m.controls).every((c) =>
      c.press.n === m.cycles && c.release.n === m.cycles && c.fresh === 2 * m.cycles),
      "Brak świeżego obrazu dla wszystkich zmian wejścia");
    assert(m.cycles >= 2 && m.movingCycles === m.cycles &&
      m.brakedCycles === m.cycles && m.lockedCycles === m.cycles,
      "Niepełny cykl ruchu, hamowania lub blokady wznowienia");
  }
  assert.equal(report.blocked, 0);
  report.ok = true;
} catch (e) {
  report.error = e.message.split("\n")[0];
} finally {
  for (let i = 0; report.preflightPassed && i < 6; i++) {
    report.after = await state().catch(() => null);
    if (report.after && !report.after.media) break;
    await delay(500);
  }
  const a = report.after;
  if (
    !a ||
    a.phase !== "active" ||
    a.mode !== 1000 ||
    a.media ||
    a.drive !== "stop_sent" ||
    a.reserved !== "reserved" ||
    a.generation !== report.before?.generation
  )
    report.ok = false;
  console.log(JSON.stringify(report, null, 2));
  await mkdir(join(dir, "tests"), { recursive: true, mode: 0o700 });
  await writeFile(
    join(dir, "tests", report.started.replaceAll(":", "-") + ".json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  );
  if (!report.ok) process.exitCode = 1;
}
