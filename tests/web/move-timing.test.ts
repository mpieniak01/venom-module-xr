import test from "node:test";
import assert from "node:assert/strict";
import { observeMoves, type MoveTiming } from "../../web-next/move-timing.ts";
import type { Pulse, Grant } from "../../web-next/watchdog.ts";

test("MOVE correlates browser timing in either order and keeps grants unchanged", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "PerformanceObserver",
  );
  const clock = Object.getOwnPropertyDescriptor(globalThis, "performance")!;
  let time = 0;
  let emit!: (entries: object[]) => void;
  let closed = false;
  class Observer {
    constructor(callback: (list: object) => void) {
      emit = (entries) => callback({ getEntries: () => entries });
    }
    observe() {}
    disconnect() {
      closed = true;
    }
  }
  Object.defineProperty(globalThis, "PerformanceObserver", {
    configurable: true,
    value: Observer,
  });
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: { now: () => time },
  });
  try {
    const rows: MoveTiming[] = [];
    const result = Promise.resolve<Grant>({
      token: "private",
      state: "moving",
    });
    const sent: (Pulse & { probe?: number })[] = [];
    const instrument = observeMoves((p) => {
      sent.push(p);
      return result;
    }, rows);
    const pulse: Pulse = { intent: "move", token: "private" };
    const stop: Pulse = { intent: "stop", token: "private" };
    for (let i = 1; i <= 7; ++i) {
      time = i * 100;
      const entry = {
        requestStart: time + 2,
        responseStart: time + 18,
        responseEnd: time + 20,
        serverTiming: [{ name: "xr", description: String(i), duration: 11 }],
      };
      assert.equal(instrument.send(pulse), result);
      if (i % 2) emit([entry]);
      time += 20 + i;
      await result;
      if (!(i % 2)) emit([entry]);
    }
    assert.equal(instrument.send(stop), result);
    assert.deepEqual(sent.at(-1), stop);
    assert.equal(sent[6].probe, 7);
    assert.equal(rows.length, 5);
    assert.deepEqual(rows[0], [7, 27, 2, 16, 11, 2, 7]);
    assert.deepEqual(rows.at(-1), [3, 23, 2, 16, 11, 2, 3]);
    instrument.close();
    assert(closed);
  } finally {
    Object.defineProperty(globalThis, "performance", clock);
    if (descriptor)
      Object.defineProperty(globalThis, "PerformanceObserver", descriptor);
    else Reflect.deleteProperty(globalThis, "PerformanceObserver");
  }
});
