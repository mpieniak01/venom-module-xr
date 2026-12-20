import test from "node:test";
import assert from "node:assert/strict";
import { inspectReadings, readLoona } from "../../scripts/loona-state.mjs";

const now = Date.parse("2026-12-20T16:30:01Z");
const base = { time: "2026-12-20T17:30:00+01:00", age_seconds: 1, battery: 98 };

test("a recent status cannot certify a cached battery", () => {
  const current = inspectReadings(base, now);
  assert(current.recentState);
  assert.equal(current.reportedBattery, 98);
  assert(!current.recentBattery);
  for (const age of [null, 61, -1, NaN, "1"])
    assert(!inspectReadings({ ...base, battery_age_seconds: age }, now).recentBattery);
  assert(inspectReadings({ ...base, battery_age_seconds: 1 }, now).recentBattery);
});

test("reject missing, stale or inconsistent status clocks", () => {
  for (const record of [null, { ...base, age_seconds: 9045 }, { ...base, time: "?" }])
    assert(!inspectReadings(record, now).recentState);
  assert(!inspectReadings(base, now + 61000).recentState);
  assert(!inspectReadings(base, now - 2000).recentState);
});

test("passive checks reject every non-diagnostic path before fetch", async () => {
  for (const path of ["status/refresh", "media", "movements", "stop", "pose", "../"])
    await assert.rejects(readLoona(path), /Niedozwolony/);
});
