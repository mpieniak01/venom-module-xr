import test from "node:test";
import assert from "node:assert/strict";
import { RiderTouch } from "../../web-next/rider-touch.ts";

const pad = (value: number) => ({
  axes: [0, 0, 0, 0], mapping: "xr-standard" as const,
  buttons: [0, value].map(v => ({pressed:v>0.5,touched:v>0,value:v})),
});
const both = (v:number) => ({left:pad(v),right:pad(v)});

test("Touch requires release, uninterrupted neutral double grip, then fresh neutral", () => {
  const grip = new RiderTouch();
  let requests = 0;
  const panel = {state:"ready" as const, arm:()=>{ requests++; }, stop:()=>{}};
  for (let t = 0; t <= 900; t += 100) grip.update(panel,both(1),t,true);
  grip.update(panel,both(0),1000,true);
  grip.update(panel,both(1),1100,true);
  grip.update(panel,both(1),1800,true);
  assert.equal(requests,0);
  grip.update(panel,both(0),1900,true);
  for (let t = 2000; t <= 2900; t += 100) grip.update(panel,both(1),t,t !== 2300);
  assert.equal(requests,0);
  grip.update(panel,both(0),3000,true);
  for (let t = 3100; t <= 4000; t += 100) grip.update(panel,both(1),t,true);
  assert.equal(requests,1);
  const armed = {...panel,state:"armed" as const};
  grip.update(armed,both(1),4100,true);
  grip.update(armed,both(0),4200,false);
  assert(grip.blocked);
  grip.update(armed,both(0),4300,true);
  assert(!grip.blocked);
  grip.update(armed,{},4400,false);
  assert(grip.blocked);
});
