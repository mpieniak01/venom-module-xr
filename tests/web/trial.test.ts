import assert from "node:assert/strict";
import test from "node:test";
import { driveChecks, Trial } from "../../web-next/trial.ts";

test("Touch checklist separates brake, gas, forward and lateral input", () => {
  assert.deepEqual(driveChecks(1, 0, 1, -1), [true, true, true, true]);
  assert.deepEqual(driveChecks(1, 1, 1, 0), [false, true, true, false]);
  assert.deepEqual(driveChecks(0.1, 0.1, 0.25, 0.25), [
    true,
    false,
    false,
    false,
  ]);
  assert.deepEqual(driveChecks(NaN, NaN, 0, 0), [false, false, false, false]);
});

const drive = {
  gas: 1,
  forward: 1,
  side: -1,
  moving: true,
  neutral: false,
  status: "Ruch wirtualny",
};
const brake = { gas: 1, brake: 1, neutral: false, status: "STOP · hamulec" };
const blocked = {
  gas: 1,
  neutral: false,
  status: "STOP · puść spusty i wycentruj drążki",
};
function setup(trial = new Trial()) {
  let time = 0;
  const sample = (
    data: Partial<Parameters<Trial["sample"]>[0]> = {},
    count = 4,
  ) => {
    for (let i = 0; i < count; i++)
      trial.sample({
        time: (time += 100),
        tracked: true,
        fresh: true,
        neutral: true,
        forward: 0,
        side: 0,
        gas: 0,
        brake: 0,
        moving: false,
        status: "Gotowy",
        ...data,
      });
  };
  sample();
  return { trial, sample };
}
test("no credit for separate sticks, stopped motion, short input or frozen frames", () => {
  const { trial, sample } = setup();
  for (const override of [
    { side: 0 },
    { forward: 0 },
    { moving: false },
    { fresh: false },
    { gas: 0 },
    { forward: -1 },
  ]) {
    sample({ ...drive, ...override }, 10);
    assert.equal(trial.passed, 1);
  }
  sample(drive, 8);
  assert.equal(trial.passed, 1);
  sample(drive, 1);
  assert.equal(trial.passed, 2);
});
test("gas release, missing controller or an unrelated STOP invalidates braking", () => {
  for (const fault of [
    { gas: 0 },
    { tracked: false },
    { status: "STOP · brak obrazu" },
    { moving: true },
  ]) {
    const { trial, sample } = setup();
    sample(drive, 9);
    sample(brake);
    assert.equal(trial.passed, 3);
    sample({ ...blocked, ...fault }, 1);
    sample(blocked, 10);
    assert.equal(trial.passed, 0);
  }
});
test("visibility requires actual hidden event, both tracked, neutral and new dual samples", () => {
  const { trial, sample } = setup();
  sample(drive, 9);
  sample(brake);
  sample(blocked, 7);
  sample();
  trial.visibility("visible-blurred");
  trial.visibility("visible");
  assert.equal(trial.passed, 5);
  trial.visibility("hidden");
  trial.visibility("visible");
  sample(drive, 10);
  sample({ tracked: false });
  assert.equal(trial.passed, 6);
  sample();
  sample(drive, 9);
  assert.deepEqual(trial.snapshot(), { passed: 8, auto: false });
});

test("endurance requires two uninterrupted minutes after resume", () => {
  const { trial, sample } = setup(new Trial(true, true));
  sample(drive, 9);
  sample(brake);
  sample(blocked, 7);
  sample();
  trial.visibility("hidden");
  trial.visibility("visible");
  sample();
  sample(drive, 1200);
  assert.equal(trial.secondsLeft(123200), 1);
  assert.equal(trial.passed, 7);
  sample({ status: "STOP · brak obrazu" }, 1);
  assert.equal(trial.passed, 6);
  assert.equal(trial.secondsLeft(123300), 120);
  sample();
  sample(drive, 1201);
  assert.equal(trial.secondsLeft(243800), 0);
  assert.deepEqual(trial.snapshot(), { passed: 8, auto: true });
});
