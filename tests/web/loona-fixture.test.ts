import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { loonaExchange, previewLoona } from "../../web-next/loona-fixture.ts";
import { allowed } from "../../scripts/policy.mjs";

const idle = { speed: 0, spin: 0, pitch: 0, moving: false, stop: false };
const moving = { ...idle, moving: true, speed: 1 };

test("Loona client decodes the offline submission examples, transport policy blocks each route", async () => {
  // Execute only the pinned sibling's API client. This context has no host network.
  const src = readFileSync(
    new URL(
      "../../../venom-module-loona/web-next/lib/loona-api.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const { code } = transformSync(src, { loader: "ts", format: "cjs" });
  for (const [input, path, expected, action] of [
    [
      { ...moving, stop: true, pitch: NaN, spin: 1 },
      "/stop",
      undefined,
      "stop",
    ],
    [
      moving,
      "/movements",
      { direction: "forward", operator_ready: true, movement_token: "00000000-0000-4000-8000-000000000000" },
      "forward-stop",
    ],
    [
      { ...moving, speed: -0.2 },
      "/movements",
      { direction: "backward", operator_ready: true, movement_token: "00000000-0000-4000-8000-000000000000" },
      "backward-stop",
    ],
    [
      { ...moving, speed: 0, spin: 1 },
      "/movements",
      { direction: "right", operator_ready: true, movement_token: "00000000-0000-4000-8000-000000000000" },
      "turn-stop",
    ],
    [
      { ...moving, speed: 0, spin: -1 },
      "/movements",
      { direction: "left", operator_ready: true, movement_token: "00000000-0000-4000-8000-000000000000" },
      "opposite-turn-stop",
    ],
    [
      idle,
      "/pose",
      { axis: "head", position: 400, operator_ready: true },
      "pose",
    ],
  ] as const) {
    const example = loonaExchange(input);
    assert(example.ok);
    const { request, response } = example;
    assert.equal(response.status, 202);
    assert.equal(response.operation.action, action);
    assert.equal(response.operation.state, "queued");
    let calls = 0;
    const module = {
      exports: {} as Pick<
        typeof import("../../../venom-module-loona/web-next/lib/loona-api"),
        "loonaRequest"
      >,
    };
    runInNewContext(code, {
      module,
      AbortSignal,
      fetch: (url: string, options: RequestInit) => {
        calls++;
        assert.equal(url, "/api/loona/v1" + path);
        assert.equal(options.method, "POST");
        assert.equal(allowed(options.method, url), false);
        assert.deepEqual(
          options.body ? JSON.parse(String(options.body)) : undefined,
          expected,
        );
        return Response.json(response.operation, { status: response.status });
      },
    });
    const result = await module.exports.loonaRequest(request.path, {
      method: "POST",
      body: request.body,
    });
    assert.equal(calls, 1);
    assert.deepEqual(result, response.operation);
  }
});

test("Loona virtual head respects endpoints and home; no pose combined with a movement", () => {
  for (const [pitch, position] of [
    [-30, 100],
    [-15, 250],
    [0, 400],
    [15, 850],
    [30, 1300],
  ]) {
    const exchange = loonaExchange({ ...idle, pitch });
    assert(exchange.ok && exchange.request.path === "/pose");
    assert.equal(exchange.request.body.position, position);
  }
  assert.equal(
    previewLoona({ ...moving, pitch: 15 }).request,
    "POST /movements · forward",
  );
  assert.match(
    previewLoona({ ...moving, speed: 0, spin: 0.2 }).response,
    /skręt/,
  );
});
test("unsupported Loona curves and invalid input produce no request", () => {
  for (const override of [
    { spin: 0.01 },
    { pitch: 31 },
    { speed: 0 },
    { speed: Infinity },
    { spin: NaN },
    { spin: 2 },
  ]) {
    const input = { ...moving, ...override };
    const result = loonaExchange(input);
    assert(!result.ok);
    assert(!("request" in result));
    assert.equal(previewLoona(input).ok, false);
  }
});
