import test from "node:test";
import assert from "node:assert/strict";
import { createReceiver, leaseMs } from "../../web-next/watchdog.ts";
function session(t: import("node:test").TestContext) {
  let time = 0;
  t.after(() => {
    time = Infinity;
  });
  const r = createReceiver(() => time);
  const initial = r.accept({ token: "", intent: "move" });
  assert.equal(initial.state, "locked");
  const ready = r.accept({ token: initial.token, intent: "neutral" });
  return {
    r,
    ready,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
test("a delayed movement expires relative to challenge issue, even before timer callback", (t) => {
  const { r, ready, advance } = session(t);
  advance(leaseMs - 10);
  const move = r.accept({ token: ready.token, intent: "move" });
  assert(r.moving());
  advance(10);
  assert(!r.moving(), "expired before timer callback");
  const expired = r.accept({ token: move.token, intent: "move" });
  assert.equal(expired.state, "locked");
  assert(!r.moving());
  assert.equal(
    r.accept({ token: expired.token, intent: "move" }).state,
    "locked",
  );
});
test("duplicate and reordered pulses cannot extend or restart a stopped session", (t) => {
  const { r, ready } = session(t);
  const move = r.accept({ token: ready.token, intent: "move" });
  const stop = r.accept({ token: move.token, intent: "stop" });
  for (const token of [move.token, ready.token, stop.token]) {
    assert.equal(r.accept({ token, intent: "move" }).state, "locked");
    assert(!r.moving());
  }
});
test("independent timer deactivates output without any subsequent request", async () => {
  const r = createReceiver();
  const initial = r.accept({ token: "", intent: "stop" });
  const ready = r.accept({ token: initial.token, intent: "neutral" });
  const move = r.accept({ token: ready.token, intent: "move" });
  assert(r.moving());
  await new Promise((resolve) => setTimeout(resolve, leaseMs + 50));
  assert(!r.moving());
  assert.equal(r.accept({ token: move.token, intent: "move" }).state, "locked");
});
