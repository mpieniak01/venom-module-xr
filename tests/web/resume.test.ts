import test from "node:test";
import assert from "node:assert/strict";
import { ResumeProbe } from "../../web-next/resume.ts";

test("resume separates render, presented frames, and post-resume replies", () => {
  const p = new ResumeProbe();
  assert.equal(p.snapshot(), undefined);
  p.resume(100, 8);
  p.send(80, 10);
  p.reply(200, 80);
  p.sample(120, 8);
  p.sample(150, 9);
  p.sample(170, 10);
  p.send(185, 110);
  p.reply(212, 185);
  p.expire(451, 100, 274, true, false);
  assert.deepEqual(p.snapshot(), {
    renderMax: 30,
    videoMax: 50,
    replyMax: 27,
    gapMax: 75,
    replies: 1,
    expired: 1,
    events: [
      {
        at: 351,
        age: 351,
        gap: 174,
        wait: 177,
        render: 281,
        video: 281,
        late: false,
      },
    ],
  });
  p.hide();
  p.sample(1000, 11);
  p.expire(1210, 200, 220, true, false);
  assert.equal(p.snapshot()?.expired, 1);
  p.resume(1500, 11);
  assert.equal(p.snapshot()?.videoMax, 0);
  assert.equal(p.snapshot()?.expired, 0);
});

test("bounded history keeps the last three expirations", () => {
  const p = new ResumeProbe();
  p.resume(0);
  for (let i = 0; i < 5; i++) p.expire(350 + i, i, 80 + i, true, true);
  assert.equal(p.snapshot()?.expired, 5);
  assert.deepEqual(
    p.snapshot()?.events.map((e) => e.at),
    [352, 353, 354],
  );
});
