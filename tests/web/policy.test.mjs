import test from "node:test";
import assert from "node:assert/strict";
import {
  allowed,
  isDashboardRead,
  liveRequestAllowed,
} from "../../scripts/policy.mjs";

test("camera requests have only the required verbs", () => {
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

test("4B browser allows XR, assets and Loona video only", () => {
  for (const [method, path] of [
    ["POST", "/api/v1/rider/control"],
    ["GET", "/api/v1/rider/status"],
    ["POST", "/api/loona/v1/movements"],
    ["DELETE", "/api/loona/v1/reservation"],
    ["POST", "/api/loona/v1/reservation"],
    ["POST", "/xr"],
    ["POST", "/_next/anything"],
  ])
    assert.equal(liveRequestAllowed(method, path, "", false), false);
  assert(liveRequestAllowed("GET", "/api/loona/v1/reservation", "", false));
  assert(!liveRequestAllowed("GET", "/api/loona/v1/reservation", "?other", false));
  assert(liveRequestAllowed("GET", "/xr", "", false));
  assert(liveRequestAllowed("GET", "/_next/static/main.js", "?v=1", false));
  assert(liveRequestAllowed("POST", "/xr", "", true));
  assert(liveRequestAllowed("POST", "/xr/telemetry", "", false));
  assert(liveRequestAllowed("POST", "/xr/supervision", "", false));
  assert(!liveRequestAllowed("GET", "/xr/supervision", "", false));
  assert(!liveRequestAllowed("POST", "/xr/supervision", "?x", false));
  assert(!liveRequestAllowed("GET", "/xr/telemetry", "", false));
  assert(!liveRequestAllowed("POST", "/xr/telemetry", "?x", false));
  assert(liveRequestAllowed("POST", "/api/loona/v1/media", "", false));
  assert(!liveRequestAllowed("POST", "/api/loona/v1/media", "?a=b", false));
});

test("4B counts only known dashboard reads separately, still blocking them", () => {
  const path = "/api/v1/queue/status";
  assert(isDashboardRead("GET", path));
  assert(!liveRequestAllowed("GET", path, "", false));
  assert(!isDashboardRead("POST", path));
  for (const other of [
    "/api/loona/v1/movements",
    "/api/v1/rider/status",
    "/api/v1/unknown",
    path + "/extra",
  ])
    assert(!isDashboardRead("GET", other));
});
