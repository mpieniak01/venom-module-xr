import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile } from "node:fs/promises";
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

test("dashboard preserves Loona drive receipts and battery faults, without assigning legacy samples", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-loona-"));
  const pad = {
    tracked: true, losses: 0, returns: 0, mask: 0, values: [0,0,0,0],
    peaks: [0,0,0,0], presses: [0,0,0,0,0],
  };
  const entry = {
    ...sample, signal: 7, event: "sample",
    touch: { left: pad, right: pad, dual: 0, history: [], status: "Gotowy", lastStop: "" },
  };
  const command = { speed: 20, moves: 3 };
  try {
    assert(await appendRecord(entry, dir, true));
    assert.equal((await readDashboard(dir)).quest.session.loona, undefined);
    for (const loona of [{speed: 41, moves: 1}, {speed: 20, moves: 0},
      {speed: 0, moves: -1}, {...command, extra: true}]) {
      assert.equal(await appendRecord({...entry, loona}, dir, true), false);
    }
    assert.equal(await appendRecord({...entry, loona: command, riderHolds: 0}, dir, true), false);
    assert(await appendRecord({...entry, seq: 2, loona: command}, dir, true));
    assert.deepEqual((await readDashboard(dir)).quest.session.loona, command);
    const status = "STOP · bateria Loony poniżej 20% · HTTP 409";
    assert(await appendRecord({...entry, event: "end", seq: 3, loona: {speed: 0, moves: 3},
      touch: {...entry.touch, status, lastStop: status}}, dir, true));
    const { quest } = await readDashboard(dir);
    assert.deepEqual(quest.session.loona, {speed: 0, moves: 3});
    assert.equal(quest.session.touch.lastStop, status);
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});

test("USB foreground mode applies only to Quest and expires without altering history", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-foreground-"));
  const file = join(dir, "quest-usb.json");
  try {
    assert(await appendRecord({ ...sample, event: "sample", frames: 2 }, dir, true));
    for (const state of ["link", "browser"]) {
      const received = new Date().toISOString();
      await writeFile(file, JSON.stringify({ state, received, tracking: "dark", transfer: "received" }));
      const { quest, emulator, other } = await readDashboard(dir);
      assert.equal(quest.tracking, "dark");
      assert.equal(quest.transfer, "received");
      assert.equal(quest.usb, state);
      assert.equal(quest.usbReceived, received);
      assert.equal(quest.session.frames, 2);
      assert.equal(emulator.usb, undefined);
      assert.equal(other.usb, undefined);
    }
    await writeFile(file, JSON.stringify({ state: "mounted", received: new Date().toISOString(), tracking: "private", transfer: "private" }));
    assert.equal((await readDashboard(dir)).quest.tracking, undefined);
    assert.equal((await readDashboard(dir)).quest.transfer, undefined);
    await writeFile(file, JSON.stringify({ state: "link", received: new Date(0).toISOString() }));
    assert.equal((await readDashboard(dir)).quest.usb, undefined);
    await writeFile(file, JSON.stringify({ state: "com.oculus.browser", received: new Date().toISOString() }));
    assert.equal((await readDashboard(dir)).quest.usb, undefined);
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});

test("visible Rider tab without focus is not a new ride or a USB wake", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-usb-"));
  const file = join(dir, "quest-usb.json");
  try {
    await appendRecord({ ...sample, event: "end", video: true, frames: 18 }, dir, true);
    const entry = {
      id: crypto.randomUUID(), stage: "rider-visible", target: "rider-live",
      seq: 1, elapsedMs: 0, trusted: false, activation: false, focus: false,
      visible: true, xr: true, secure: true, policy: true, error: "",
    };
    assert(await appendRecord(entry, dir, true));
    await writeFile(file, JSON.stringify({state:"standby",received:new Date().toISOString()}));
    const {quest, emulator} = await readDashboard(dir);
    assert.equal(quest.usb, "standby");
    assert.equal(emulator.usb, undefined);
    assert.equal(quest.attempt.rider, true);
    assert.equal(quest.attempt.visible, true);
    assert.equal(quest.attempt.focus, false);
    assert.equal(quest.session.event, "end");
    await writeFile(file, JSON.stringify({state:"mounted",received:new Date(0).toISOString()}));
    assert.equal((await readDashboard(dir)).quest.usb, undefined);
    await writeFile(file, "{");
    assert.equal((await readDashboard(dir)).quest.session.frames, 18);
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
});
