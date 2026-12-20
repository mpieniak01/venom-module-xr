import test from "node:test";
import assert from "node:assert/strict";
import { sessionRows, controllerStatus, mapping } from "./quest-usb.mjs";

const start = {
  event: "start", seq: 1, id: "new", training: { robot: "sim" },
  trial: { auto: true }, emulated: true, quest: true, video: false,
};
const sample = { ...start, seq: 2, event: "sample" };
const tail = { ...sample, id: "previous", seq: 42 };
const lines = (...rows) => rows.map((r) => JSON.stringify(r) + "\n").join("");

test("Quest USB waits for a new start and a complete line", () => {
  assert.deepEqual(sessionRows(lines(tail) + '{"seq":'), []);
  assert.deepEqual(sessionRows(lines(tail, start, sample)), [start, sample]);
  assert.deepEqual(sessionRows(lines({ ...start, emulated: false })), []);
});

test("Quest USB rejects overlapping tests, PC and non-training rows", () => {
  for (const extra of [
    tail, { ...start, id: "concurrent" }, { ...sample, quest: false },
    { ...sample, training: { robot: "other" } }, { ...sample, video: true },
  ]) assert.throws(() => sessionRows(lines(start, extra)), /Quest/);
});

test("physical Touch status keeps tracking separate from connectivity and omits identifiers", () => {
  const rows = [
    "Paired device: hidden, Type:  Right, Battery:  60%, Serial Number: hidden, ExternalStatus: CONNECTED_ACTIVE, TrackingStatus: NONE, BrightnessLevel: GOOD",
    "Paired device: hidden, Type: Left, Battery:  110%, ExternalStatus: OFFLINE, TrackingStatus: NONE",
    "Type: Right, Battery: 80%, ExternalStatus: old",
  ];
  assert.deepEqual(controllerStatus(rows.join("\r\n")), {
    Right: { battery: 60, connection: "CONNECTED_ACTIVE", tracking: "NONE" },
    Left: { battery: null, connection: "OFFLINE", tracking: "NONE" },
  });
  assert.deepEqual(controllerStatus(""), {});
});

test("only the headset side of reverse lines identifies an existing 3300 mapping", () => {
  assert.equal(mapping("UsbFfs tcp:4400 tcp:3300\r\n"), undefined);
  assert.equal(mapping("UsbFfs tcp:3300 tcp:34955\r\n"), "tcp:34955");
  assert.equal(mapping("UsbFfs tcp:3300 tcp:3300\r\n"), "tcp:3300");
});
