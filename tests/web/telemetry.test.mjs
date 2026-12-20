import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, unlink, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collect } from "../../scripts/telemetry.mjs";

test("local only, strict fields and append across requests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-test-"));
  const sample = {
    id: crypto.randomUUID(),
    seq: 1,
    event: "start",
    elapsedMs: 0,
    frames: 0,
    jointSamples: 0,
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
  async function send(data, origin = "http://localhost:3318") {
    let code;
    const req = Object.assign([JSON.stringify(data)], {
      method: "POST",
      headers: {
        origin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
    });
    await collect(
      req,
      {
        writeHead(n) {
          code = n;
          return { end() {} };
        },
      },
      dir,
    );
    return code;
  }
  try {
    assert.equal(await send(sample, "https://other.invalid"), 403);
    assert.equal(await send({ ...sample, image: "no" }), 400);
    assert.equal(await send("x".repeat(1025)), 413);
    assert.equal(await send(sample), 204);
    assert.equal(await send({ ...sample, event: "end", seq: 2 }), 204);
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
