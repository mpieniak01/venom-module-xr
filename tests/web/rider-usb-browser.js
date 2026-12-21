// Isolated test origin only. All motion goes to the in-memory fixture.
import { enter } from "../../web-next/scene";
if (USB_PC) require("../../web-next/emulator").installQuest();
const send = (data) => fetch("event", { method: "POST", body: JSON.stringify(data) });
let ready,
  armed,
  last,
  end,
  samples = 0;
const directions = [
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, -1],
  [0, 0, 1],
  [1, -1, 0],
  [-1, 1, 0],
  [0, -1, 1],
];
const pad = (x, y, trigger, grip, exit, stop) => ({
  mapping: "xr-standard",
  axes: [0, 0, x, y],
  buttons: [trigger, Number(grip), 0, 0, Number(exit), Number(stop)].map((value) => ({
    value,
    pressed: value > 0.1,
    touched: value > 0,
  })),
});
window.benchHands = () => {
  const now = performance.now();
  const grip = ready && !armed && now - ready > 350;
  const elapsed = armed ? now - armed - 600 : -1;
  const i = Math.floor(elapsed / 710),
    phase = elapsed % 710;
  const [x, y, turn] = directions[i] || [0, 0, 0];
  const gas = directions[i] && phase < 435 ? 0.6 : 0;
  const brake = i === 0 && phase >= 250 && phase < 415;
  samples++;
  return {
    left: pad(gas ? x : 0, gas ? y : 0, Number(brake), grip, !!end && now - end > 280, false),
    right: pad(gas ? turn : 0, 0, gas, grip, false, i >= directions.length),
  };
};
async function start() {
  void send({ stage: "request" });
  const session = await navigator.xr.requestSession("immersive-vr");
  await send({ stage: "immersive-vr" });
  setTimeout(() => session.end().catch(() => {}), 22000);
  await enter(
    session,
    document.createElement("video"),
    () => false,
    () =>
      send({
        stage: "end",
        samples,
        frames: last?.frames,
        joint: last?.jointSamples,
        dual: last?.dualStickSamples,
        width: last?.width,
        height: last?.height,
        mock: last?.riderAck,
      }),
    (step) => void send({ step }),
    async (row) => {
      last = row;
    },
    false,
    undefined,
    {
      robot: "rider",
      offline: false,
      faults: new Set(),
      stats() {},
      detail() {},
      select() {},
      riderLive({ state }) {
        void send({ state, samples });
        if (state === "ready") ready ??= performance.now();
        if (state === "armed") armed ??= performance.now();
        if (state === "closed") end ??= performance.now();
      },
      report(status) {
        void send({ status, samples });
      },
    },
  );
}
document.querySelector("#usb-bench").addEventListener("click", (event) => {
  if (!event.isTrusted || document.hidden) return;
  event.currentTarget.disabled = true;
  start().catch((e) => send({ stage: "failed", error: e.name }));
});
const readyPage = () => {
  if (document.hasFocus() && !document.hidden) void send({ stage: "ready" });
  else setTimeout(readyPage, 100);
};
readyPage();
