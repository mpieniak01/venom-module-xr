import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readDashboard } from "../../web-next/dashboard.mjs";
import { POST } from "../../web-next/telemetry-route.mjs";
import { appendRecord } from "../../web-next/records.mjs";

const sample = {
  id: crypto.randomUUID(),
  seq: 1,
  event: "start",
  elapsedMs: 0,
  frames: 0,
  jointSamples: 0,
  dualStickSamples: 0,
  width: 0,
  height: 0,
  left: false,
  right: false,
  both: false,
  video: false,
  combined: false,
  movement: false,
  stop: false,
  movingWithVideo: false,
};
test("strict fields and append across requests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-test-"));
  const send = (item) => appendRecord(item, dir);
  try {
    assert.equal(await send({ ...sample, image: "no" }), false);
    assert.equal(await send("x".repeat(1025)), false);
    assert.equal(await send(sample), true);
    assert.equal(await send({ ...sample, event: "end", seq: 2 }), true);
    const files = await readdir(dir);
    const logs = await Promise.all(
      files.sort().map((f) => readFile(join(dir, f), "utf8")),
    );
    assert.deepEqual(
      logs
        .join("")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line).seq),
      [1, 2],
    );
  } finally {
    for (const f of await readdir(dir)) await unlink(join(dir, f));
    await rmdir(dir);
  }
});

test("separate Quest, PC and emulator even for late samples and missing signal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-dashboard-"));
  try {
    assert.deepEqual(await readDashboard(dir), {
      emulator: {},
      quest: {},
      other: {},
    });
    assert.equal(await appendRecord({ ...sample, signal: 8 }, dir), false);
    assert.equal(await appendRecord({ ...sample, quest: true }, dir), false);
    await appendRecord(
      { ...sample, seq: 3, event: "end", video: true, frames: 40 },
      dir,
      true,
    );
    await appendRecord(
      { ...sample, seq: 2, event: "sample", signal: 7 },
      dir,
      true,
    );
    await appendRecord(
      { ...sample, emulated: true, signal: 3, event: "sample" },
      dir,
      true,
    );
    await appendRecord(sample, dir);
    const { emulator, quest, other } = await readDashboard(dir);
    const records = (await Promise.all(
      (await readdir(dir)).map((file) => readFile(join(dir, file), "utf8")),
    )).join("").trim().split("\n").map(JSON.parse);
    assert.equal(records.find((row) => row.emulated)?.quest, true);
    assert.equal(emulator.session.signal, 3);
    assert.equal(quest.session.event, "end");
    assert.equal(quest.session.frames, 40);
    assert.equal(other.session.event, "start");
    assert.equal(other.session.signal, undefined);
    assert.equal("id" in quest.session, false);
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});

test("training profile is optional, strictly scoped and survives dashboard reload", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-training-"));
  const counters = {
    frames: 5,
    joint: 4,
    dual: 2,
    hidden: 0,
    resumed: 0,
    afterJoint: 0,
    afterDual: 0,
  };
  const save = (extra, seq = 1) =>
    appendRecord(
      { ...sample, seq, emulated: true, training: { ...counters, ...extra } },
      dir,
    );
  try {
    assert(await save({}));
    assert.deepEqual(
      (await readDashboard(dir)).emulator.session.training,
      counters,
    );
    assert(await save({ robot: "sim" }, 2));
    assert.equal(
      (await readDashboard(dir)).emulator.session.training.robot,
      "sim",
    );
    assert(await save({ robot: "loona" }, 3));
    assert.equal(
      (await readDashboard(dir)).emulator.session.training.robot,
      "loona",
    );
    assert(await save({ robot: "rider" }, 4));
    assert(await save({ robot: "loona" }, 3));
    for (const robot of ["unknown", null, 1, [], undefined]) {
      assert.equal(await save({ robot }, 5), false);
    }
    assert.equal(await save({ robot: "loona", extra: 1 }, 5), false);
    assert.equal(await save({ robot: "rider", dual: 6 }, 5), false);
    assert.equal(await appendRecord({ ...sample, robot: "rider" }, dir), false);
    assert.equal(
      (await readDashboard(dir)).emulator.session.training.robot,
      "rider",
    );
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});

test("same-origin JSON writes only, with bounded input and no command channel", async () => {
  const flag = process.env.NEXT_PUBLIC_FEATURE_XR;
  const host = "127.0.0.1:3300";
  const send = async (body, extra = {}) =>
    (
      await POST(
        new Request("http://" + host + "/xr/telemetry", {
          method: "POST",
          headers: {
            host,
            origin: "http://" + host,
            "sec-fetch-site": "same-origin",
            "content-type": "application/json",
            ...extra,
          },
          body,
        }),
      )
    ).status;
  try {
    process.env.NEXT_PUBLIC_FEATURE_XR = "false";
    assert.equal(await send("{}"), 403);
    process.env.NEXT_PUBLIC_FEATURE_XR = "true";
    assert.equal(await send("{}", { origin: "http://localhost:3300" }), 403);
    assert.equal(await send("{}", { "sec-fetch-site": "cross-site" }), 403);
    assert.equal(await send("{}", { "content-type": "text/plain" }), 415);
    assert.equal(await send("x".repeat(4097)), 413);
    assert.equal(await send("{"), 400);
    assert.equal(await send(JSON.stringify({ intent: "move" })), 400);
  } finally {
    if (flag === undefined) delete process.env.NEXT_PUBLIC_FEATURE_XR;
    else process.env.NEXT_PUBLIC_FEATURE_XR = flag;
  }
});
