import test from "node:test";
import assert from "node:assert/strict";
import { allowed } from "../../scripts/policy.mjs";

test("preview routes have only the required verbs", () => {
  for (const [method, path] of [
    ["GET", "status"],
    ["GET", "operations/abc-123"],
    ["GET", "media/a/events"],
    ["POST", "media"],
    ["POST", "media/a/signal"],
    ["POST", "media/a/frame"],
    ["DELETE", "media/a"],
  ]) {
    assert.ok(allowed(method, "/api/loona/v1/" + path));
  }
});
test("no control, session, reservation or path escapes", () => {
  for (const suffix of [
    "movements",
    "pilot",
    "pilot/heartbeat",
    "reservation",
    "actions",
    "pose",
    "stop",
    "program",
    "shows",
    "media/../pilot",
    "media/%2f/frame",
    "media?path=pilot",
  ]) {
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      assert.equal(allowed(method, "/api/loona/v1/" + suffix), false);
    }
  }
});
