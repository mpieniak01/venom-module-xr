import test from "node:test";
import assert from "node:assert/strict";
import { SessionCheck } from "../../web-next/check.ts";

test("requires advancing frames with both controllers and hides frozen picture", () => {
  const check = new SessionCheck();
  assert.equal(check.sample(0, 3, true), false);
  assert.equal(check.sample(50, 4, false), true);
  assert.equal(check.sample(1550, 4, true), false);
  assert.equal(check.combined, false);
  assert.equal(check.sample(1600, 5, true, true), true);
  assert.equal(check.movingWithVideo, true);
  assert.equal(check.jointSamples, 1);
  assert.equal(check.frames, 2);
  assert.equal(check.combined, true);
  assert.equal(check.sample(1650, undefined, true), false);
  assert.equal(check.sample(1700, 10, true), false);
  assert.equal(check.sample(1750, 0, true), false);
});

test("dual stick samples need fresh frames and both active sticks", () => {
  const c = new SessionCheck();
  c.sample(0, 1, true, true, true);
  c.sample(50, 1, true, true, true);
  c.sample(100, 2, false, true, true);
  c.sample(150, 3, true, false, true);
  c.sample(200, 4, true, true, false);
  c.sample(500, 5, true, true, true);
  assert.equal(c.dualStickSamples, 0);
  c.sample(550, 6, true, true, true);
  assert.equal(c.dualStickSamples, 1);
});
