import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export { drawHUD } from "./hud";', resolveDir: process.cwd() + "/web-next" },
  platform: "node", format: "esm", bundle: true, write: false,
});
const { drawHUD } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"),
);

function render(robot, mode, input = {}, message = "", vision) {
  const labels = new Set();
  const context = new Proxy({ fillText: text => labels.add(text) }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  const sim = { robot, spin: 0, speed: 0, pitch: 0 };
  const pilot = robot === "loona" ? {
    text: { title: "Loona · napęd fizyczny", throttle: "Gaz" },
    accepted: 0, speed: 0, steer: 0, headPosition: 400,
  } : undefined;
  drawHUD(context, sim, input, !!robot, !!mode, 0, 0, false, message,
    undefined, undefined, undefined, pilot, false, robot === "rider", mode, vision);
  return labels;
}

test("idle browser window does not claim a robot, simulation or tracked input", () => {
  const labels = render();
  assert.ok(labels.has("Okno przeglądarki"));
  assert.ok(labels.has("Napęd wyłączony"));
  assert.ok(!labels.has("TYLKO SYMULACJA"));
  assert.ok(!labels.has("Kamera Loony"));
});

for (const robot of ["loona", "rider"]) {
  test(robot + " · Vision shares the HUD with the robot name, Touch state and STOP", () => {
    const header = { title: "Vision · Obiekty 2", detail: "Słabe światło · Ruch #3", warning: true };
    const labels = render(robot, "touch", {}, "STOP · B", header);
    assert.ok(labels.has(robot === "loona" ? "XR   /   LOONA" : "XR   /   RIDER-PI"));
    assert.ok(labels.has(header.title) && labels.has(header.detail));
    assert.ok(labels.has("VR · Touch") && labels.has("STOP · B"));
    assert.ok(!render(robot, "touch").has(header.detail));
  });

  test(robot + " · HUD distinguishes missing, tracked, and keyboard input", () => {
    const pad = { buttons: [{ value: 0 }], axes: [0, 0, 0, 0] };
    const missing = render(robot, "touch", { left: pad }, "STOP · brak prawego Touch");
    assert.ok(missing.has("VR · Touch"));
    assert.ok(missing.has("X/Y · OK"));
    assert.ok(missing.has("A/B · brak"));
    assert.ok(missing.has("STOP · brak prawego Touch"));
    assert.ok(!missing.has("TYLKO SYMULACJA"));
    const both = { left: pad, right: pad };
    const resumed = render(robot, "touch", both);
    assert.ok(resumed.has("X/Y · OK") && resumed.has("A/B · OK"));
    for (const [value, label] of [[0, "×0,60"], [0.5, "×0,80"], [1, "×1,00"]]) {
      const touch = render(robot, "touch", { left: pad, right: { ...pad, buttons: [{ value }] } });
      assert(touch.has("P   PRZYSPIESZ") && touch.has(label));
    }
    const pc = render(robot, "keyboard", both);
    assert.ok(pc.has("PC · klawiatura") && pc.has("WASD") && pc.has("U   PRZYSPIESZ"));
    assert.ok(!pc.has("A/B · OK"));
  });
}

test("Rider USB fallback distinguishes keyboard from Touch in VR", () => {
  const labels = render("rider", "usb");
  assert.ok(labels.has("VR · klawiatura USB"));
  assert.ok(!labels.has("VR · Touch"));
  assert.ok(labels.has("Spacja   Włącz jazdę"));
});
