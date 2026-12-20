import { after, test } from "node:test";
import assert from "node:assert/strict";
import { exchange } from "../../web-next/exchange.ts";
import { POST } from "../../web-next/supervision-route.mjs";

const origin = "http://127.0.0.1:3300";
const prior = process.env.NEXT_PUBLIC_FEATURE_XR;
process.env.NEXT_PUBLIC_FEATURE_XR = "true";
after(() => {
  if (prior === undefined) delete process.env.NEXT_PUBLIC_FEATURE_XR;
  else process.env.NEXT_PUBLIC_FEATURE_XR = prior;
});
const stop = { intent: "stop", token: "" } as const;
function post(body: string, extra = {}) {
  return POST(
    new Request(origin + "/xr/supervision", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: new URL(origin).host,
        origin,
        "sec-fetch-site": "same-origin",
        ...extra,
      },
      body,
    }),
  );
}
test("reject cross-origin, oversized and invalid supervision without creating grants", async () => {
  const good = JSON.stringify(stop);
  assert.equal(
    (await post(good, { origin: "http://other.invalid" })).status,
    403,
  );
  assert.equal(
    (await post(good, { "sec-fetch-site": "cross-site" })).status,
    403,
  );
  assert.equal(
    (await post(good, { "content-type": "text/plain" })).status,
    415,
  );
  assert.equal((await post(" ".repeat(257))).status, 413);
  for (const invalid of [
    "{",
    "[]",
    "null",
    JSON.stringify({ ...stop, intent: "drive" }),
    JSON.stringify({ ...stop, token: "bad" }),
    JSON.stringify({ ...stop, robot: "sim" }),
    JSON.stringify({ ...stop, probe: 1 }),
    JSON.stringify({ ...stop, intent: "move", probe: 0 }),
  ]) {
    assert.equal((await post(invalid)).status, 400);
  }
});
test("STOP bypasses an outstanding MOVE. Replays and revoked grants stay locked", async (t) => {
  const gate = Promise.withResolvers<void>();
  const sent = Promise.withResolvers<void>();
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, opts: RequestInit) => {
      assert.equal(path, "/xr/supervision");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.mode, "same-origin");
      assert.equal(opts.method, "POST");
      const kind = JSON.parse(String(opts.body)).intent;
      assert.equal(opts.keepalive, kind === "stop");
      const result = await post(String(opts.body));
      if (kind === "move") {
        sent.resolve();
        await gate.promise;
      }
      return result;
    },
  );
  const initial = await exchange(stop);
  const ready = await exchange({ token: initial.token, intent: "neutral" });
  assert.equal(ready.state, "ready");
  const pending = exchange({ token: ready.token, intent: "move" });
  await sent.promise;
  assert.equal(
    (await exchange({ ...stop, token: ready.token })).state,
    "locked",
  );
  gate.resolve();
  const late = await pending;
  assert.equal(late.state, "moving");
  const revoked = await exchange({ ...stop, token: late.token });
  for (const token of [ready.token, late.token, revoked.token])
    assert.equal((await exchange({ token, intent: "move" })).state, "locked");
});
test("client fails closed on loss or mismatched response and never retries", async (t) => {
  const token = crypto.randomUUID();
  const replies = [
    () => Promise.reject(new Error("offline")),
    () => new Response(null, { status: 503 }),
    () => Response.json({ token, state: "moving" }),
    () => Response.json({ token: "", state: "locked" }),
    () => new Response("{"),
  ];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => replies[calls++]());
  for (const _ of replies) await assert.rejects(exchange(stop));
  assert.equal(calls, replies.length);
});
