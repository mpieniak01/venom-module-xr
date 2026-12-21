import assert from "node:assert/strict";
import { distribution } from "./live-metrics.mjs";

// A single clock for the visible stimulus and the returning WebRTC frames.
// Calibrate bright/dark cells on four transitions. Persist only timing summaries.
export async function optical(page) {
  await page.bringToFront();
  const result = await page.evaluate(async () => {
    const video = document.querySelector("video");
    const screen = document.createElement("div");
    screen.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:grid;place-items:start center;padding:8vh;color:#888;font:bold 24px system-ui;background:#191919";
    screen.textContent = "Venom XR · Pomiar kamery · Bez jazdy";
    document.body.append(screen);
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 36;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    const frames = [],
      edges = [];
    let id;
    const capture = (_, m) => {
      c.drawImage(video, 0, 0, 48, 36);
      const data = c.getImageData(0, 0, 48, 36).data;
      frames.push({
        time: m.expectedDisplayTime,
        values: Uint8Array.from({ length: 48 * 36 }, (_, i) => data[4 * i + 1]),
      });
      id = video.requestVideoFrameCallback(capture);
    };
    try {
      id = video.requestVideoFrameCallback(capture);
      for (let i = 0; i < 19; i++) {
        await new Promise((resolve) =>
          requestAnimationFrame(() => {
            screen.style.background = i % 2 ? "#dedede" : "#191919";
            edges.push(performance.now());
            resolve();
          }),
        );
        await new Promise((r) => setTimeout(r, 1400 + ((137 * i) % 400)));
      }
    } finally {
      video.cancelVideoFrameCallback(id);
      screen.remove();
    }
    const ref = edges
      .slice(0, 5)
      .map((t, i) =>
        frames.filter((f) => f.time >= t + 850 && f.time < edges[i + 1]),
      );
    if (ref.some((v) => v.length < 3))
      return { error: "insufficient calibration frames" };
    const means = ref.map((list) =>
      Array.from(
        list[0].values,
        (_, i) => list.reduce((s, f) => s + f.values[i], 0) / list.length,
      ),
    );
    const cells = [];
    for (let i = 0; i < 48 * 36; i++) {
      const lo = Math.max(means[0][i], means[2][i], means[4][i]);
      const hi = Math.min(means[1][i], means[3][i]);
      if (hi - lo >= 32) cells.push({ i, mid: (lo + hi) / 2 });
    }
    if (cells.length < 5)
      return { error: "no reliable optical contrast", cells: cells.length };
    const values = frames.map((f) => ({
      time: f.time,
      level:
        cells.filter(({ i, mid }) => f.values[i] > mid).length / cells.length,
    }));
    const samples = [];
    for (let i = 5; i < edges.length; i++) {
      const at = edges[i],
        bright = i % 2;
      const before = values.filter((f) => f.time < at && f.time > at - 250);
      const after = values.filter((f) => f.time >= at && f.time < at + 1250);
      const matches = (f) => (bright ? f.level >= 0.65 : f.level <= 0.35);
      if (
        before.length < 2 ||
        !before.every((f) => (bright ? f.level < 0.35 : f.level > 0.65))
      )
        continue;
      const change = after.find(
        (f, j) => matches(f) && after[j + 1] && matches(after[j + 1]),
      );
      if (change) samples.push(Math.round(change.time - at));
    }
    return { cells: cells.length, attempts: edges.length - 5, samples };
  });
  return { ...result, stimulusToDisplayMs: distribution(result.samples ?? []) };
}

export async function faults(page, advance, events = [], stopPreview) {
  const gate = page.locator("[data-xr-gate]");
  const wait = async (match) => {
    await page.waitForFunction(
      (pattern) =>
        new RegExp(pattern).test(
          document.querySelector("[data-xr-gate]")?.textContent ?? "",
        ),
      match,
      { timeout: 4000 },
    );
    return gate.innerText();
  };
  for (const key of ["1", "2", "3", "pause"]) {
    await wait("^Gotowy");
    await page.keyboard.down("u");
    await page.keyboard.down("w");
    try {
      await wait("^Ruch wirtualny");
      const at = performance.now();
      if (key === "pause")
        await page.locator("video").evaluate((v) => v.pause());
      else await page.keyboard.down(key);
      const reason = await wait(
        {
          1: "obraz zatrzymany",
          2: "brak kontrolera",
          3: "brak połączenia",
          pause: "brak obrazu",
        }[key],
      );
      const elapsed = Math.round(performance.now() - at);
      await stopPreview?.waitFor({ timeout: 1000 });
      if (key === "pause")
        await page.locator("video").evaluate((v) => v.play());
      else await page.keyboard.up(key);
      await advance(5);
      const recovery = await wait("puść spusty");
      assert(!recovery.includes("Ruch wirtualny"));
      if (stopPreview) assert(await stopPreview.isVisible());
      events.push({ key, reason, elapsed, recovery });
    } finally {
      if (key !== "pause") await page.keyboard.up(key);
      await page.keyboard.up("w");
      await page.keyboard.up("u");
    }
  }
  await wait("^Gotowy");
  return events;
}
