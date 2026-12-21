import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { previewRider, riderFixture } from "../../web-next/rider-fixture.ts";

const idle = { speed: 0, spin: 0, pitch: 0, moving: false, stop: false };
const drive = { ...idle, moving: true, speed: 1 };
function acceptedBody(input: typeof idle) {
  const sample = riderFixture(input);
  assert.ok("body" in sample);
  return sample.body;
}
const fixtures = [
  [1, 0, "forward"],
  [-1, 0, "backward"],
  [0, -1, "left"],
  [0, 1, "right"],
] as const;

test("Rider demo uses analog axes and device settings", () => {
  for (const [speed, spin, direction] of fixtures) {
    const input = { ...drive, speed, spin };
    const sample = riderFixture(input);
    assert.ok("body" in sample);
    assert.deepEqual(sample.body, {
      action: "move",
      direction,
      mode: "hold",
      device_settings: true,
      analog: { vx: speed, yaw: spin },
      ...(spin ? { turn_mode: "in_place" } : {}),
    });
    assert.equal(sample.data?.ack.physical_completion, "not_applicable");
    assert.equal(previewRider(input).ok, true);
    assert.match(previewRider(input).request, new RegExp(direction));
  }
  assert.deepEqual(acceptedBody({ ...drive, speed: -0.35, spin: 0.2 }).analog, { vx: -0.35, yaw: 0.2 });
});

test("Rider rejects unsupported motion without guessing an alternative", () => {
  for (const input of [
    { spin: 1.01 },
    { pitch: 1 },
    { speed: 0 },
    { speed: NaN },
    { spin: Infinity },
    { speed: -1.1 },
  ]) {
    const invalid = { ...drive, ...input };
    assert.equal(previewRider(invalid).ok, false);
    assert.ok(!("body" in riderFixture(invalid)));
  }
  assert.deepEqual(riderFixture({ ...drive, speed: 0, spin: 1 }, 0), {
    error: "in_place_turn_unsupported",
  });
  assert.deepEqual(riderFixture({ ...drive, moving: false }), { idle: true });
  assert.equal(previewRider(idle).response, "Bez żądania");
  assert.deepEqual(
    acceptedBody({ ...drive, stop: true, pitch: 1, spin: NaN }),
    { action: "stop" },
  );
  assert.match(previewRider({ ...drive, stop: true }).request, /stop/);
});

const rider = new URL("../../../venom-module-rider/", import.meta.url);
const root = new URL("../../", rider);
const python = new URL(".venv/bin/python", root);

test(
  "Rider module accepts fixture fields in its panel and Command schema",
  {
    skip: !existsSync(rider) && "XR standalone without the Rider checkout",
  },
  async () => {
    const { DIRECTIONS, commandAccepted, data } = await import(
      new URL("web-next/lib/model.ts", rider).href
    );
    assert.deepEqual(
      new Set(DIRECTIONS),
      new Set(fixtures.map(([, , name]) => name)),
    );
    for (const input of [
      ...fixtures.map(([speed, spin]) => ({ ...drive, speed, spin })),
      { ...idle, stop: true },
    ]) {
      const sample = riderFixture(input);
      assert.ok("data" in sample);
      const envelope = { meta: {}, data: sample.data };
      assert(commandAccepted(envelope));
      assert.equal(data(envelope).ack.action, sample.body.action);
      assert(
        !commandAccepted({
          meta: {},
          data: { error: "in_place_turn_unsupported" },
        }),
      );
    }
    const bodies = fixtures.map(([speed, spin]) =>
      acceptedBody({ ...drive, speed, spin }),
    );
    bodies.push(acceptedBody({ ...drive, speed: -0.35, spin: 0.2 }));
    bodies.push(acceptedBody({ ...idle, stop: true }));
    const validation = spawnSync(
      existsSync(python) ? ".venv/bin/python" : "python3",
      [
        "-c",
        `
import json, sys
sys.path.insert(0, sys.argv[1])
from venom_module_rider.api.schemas import Command
for body in json.load(sys.stdin):
    if "analog" in body:
        body["panel_id"] = "xr-offline-fixture"
    command = Command.model_validate(body)
    assert command.model_dump(exclude_unset=True) == body
`,
        fileURLToPath(rider),
      ],
      { cwd: root, input: JSON.stringify(bodies), encoding: "utf8" },
    );
    assert.equal(validation.status, 0, validation.stderr);
  },
);
