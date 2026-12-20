import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, unlink, rmdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Synthetic fixtures are written only in a private test directory.
test("readiness requires separate complete runs, continuous MOVE and a clean log", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-gate-"));
  const day = "2001-01-01",
    since = day + "T00:00:00Z";
  const at = (ms) => new Date(Date.parse(since) + ms).toISOString();
  const entry = crypto.randomUUID();
  const pad = {
    tracked: true,
    losses: 0,
    returns: 0,
    presses: [1, 0, 0, 0, 0],
    mask: 0,
    values: [0, 0, 0, 0],
    peaks: [100, 100, 100, 0],
  };
  const logs = (xs) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
  function run(auto, offset, duration) {
    const id = crypto.randomUUID();
    const events = [
      "start",
      "sample",
      "sample",
      "sample",
      "sample",
      "sample",
      "hidden",
      "visible",
      "sample",
      "sample",
      "end",
    ];
    return events.map((event, i) => {
      const elapsedMs =
        Math.min(i, 8) * 1000 + (i >= 9 ? duration : 0) + (i === 10 ? 200 : 0);
      return {
        received: at(offset + elapsedMs),
        quest: true,
        emulated: auto,
        id,
        seq: i + 1,
        event,
        elapsedMs,
        frames: 0,
        jointSamples: 0,
        dualStickSamples: 0,
        width: 0,
        height: 0,
        left: true,
        right: true,
        both: true,
        video: false,
        combined: false,
        movement: i >= 2,
        stop: false,
        movingWithVideo: false,
        trial: { auto, passed: [0, 1, 2, 3, 4, 5, 5, 6, 7, 8, 8][i] },
        training: {
          robot: "sim",
          frames: i * 20,
          joint: i * 15,
          dual: i * 5,
          hidden: Number(i >= 6),
          resumed: Number(i >= 7),
          afterJoint: i > 7 ? 10 : 0,
          afterDual: i > 8 ? 4 : 0,
        },
        touch: {
          left: pad,
          right: pad,
          dual: i,
          status: "Gotowy",
          lastStop: "",
          history: [],
        },
        ...(event === "end"
          ? {
              resume: {
                renderMax: 51,
                videoMax: 100,
                replyMax: 40,
                gapMax: 90,
                replies: auto ? 1400 : 24,
                expired: 0,
                events: [],
                ...(auto ? { moves: [[20, 10, 1, 5, 3, 1, 3]] } : {}),
              },
            }
          : {}),
      };
    });
  }
  const auto = run(true, 0, 120000),
    manual = run(false, 150000, 1000);
  async function check(rows, ok = false, extra = "") {
    await writeFile(join(dir, day + ".jsonl"), logs(rows) + extra);
    const p = spawnSync(
      process.execPath,
      ["tests/web/readiness.mjs", since, dir],
      { encoding: "utf8" },
    );
    assert.equal(p.status, ok ? 0 : 1, p.stderr + p.stdout);
    assert.equal(JSON.parse(p.stdout).paired, ok);
    for (const s of [entry, auto[0].id, manual[0].id, "private-field"])
      assert.ok(!(p.stdout + p.stderr).includes(s));
  }
  try {
    await writeFile(
      join(dir, day + ".entry.jsonl"),
      logs(
        [
          "click",
          "request",
          "granted",
          "import",
          "renderer",
          "binding",
          "bound",
          "frame",
        ].map((stage, i) => ({
          id: entry,
          stage,
          seq: i + 1,
          elapsedMs: i * 10,
          received: at(149950 + i * 10),
          quest: true,
          trusted: true,
          activation: true,
          secure: true,
          focus: true,
          visible: true,
          xr: true,
          policy: null,
          error: "",
        })),
      ),
    );
    await check([...auto, ...manual], true);
    await check([...auto, ...manual], false, '{"private-field"');
    await check(auto);
    await check([...auto.map(({ quest, ...row }) => row), ...manual]);
    await check([...auto.map((row, i) => i ? row : { ...row, quest: false }), ...manual]);
    await check([...run(true, 0, 119999), ...manual]);
    await check([...run(true, 30000, 120000), ...manual]);
    await check([...auto, ...manual.slice(0, -1)]);
    await check([...auto.filter((x) => x.seq !== 6), ...manual]);
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});
