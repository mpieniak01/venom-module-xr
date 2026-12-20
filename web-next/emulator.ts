import { steps } from "./trial";
import { bindings } from "./bindings";
import { XRDevice, metaQuest3 } from "iwer";

export function installQuest(faults?: Set<string>, automatic = false, physical = false) {
  const device = new XRDevice(metaQuest3);
  const { left, right } = device.controllers;
  if (!left || !right) throw new Error("Brak kontrolerów Touch");
  // Park the simulated grips above the course so both guides stay readable.
  left.position.set(-0.19, device.position.y + 0.26, -0.47);
  right.position.set(0.19, device.position.y + 0.26, -0.47);
  const keys = new Set<string>();
  const controls = new Set([
    "KeyW",
    "KeyS",
    "KeyA",
    "KeyD",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    ...Object.values(bindings)
      .flat()
      .map(([, key]) => "Key" + key),
    "ShiftLeft",
    "ShiftRight",
    "Escape",
    ...(faults ? ["Digit1", "Digit2", "Digit3"] : []),
  ]);
  const down = (code: string) => Number(keys.has(code));
  const update = () => {
    const scale = down("ShiftLeft") || down("ShiftRight") ? 0.5 : 1;
    left.updateAxes(
      "thumbstick",
      scale * (down("KeyD") - down("KeyA")),
      scale * (down("KeyS") - down("KeyW")),
    );
    right.updateAxes(
      "thumbstick",
      scale * (down("ArrowRight") - down("ArrowLeft")),
      scale * (down("ArrowDown") - down("ArrowUp")),
    );
    for (const side of ["left", "right"] as const) {
      const pad = side === "left" ? left : right;
      for (const [id, key] of bindings[side]) {
        const value = down("Key" + key) || (key === "X" ? down("Escape") : 0);
        pad.updateButtonValue(
          id,
          id === "trigger" || id === "squeeze" ? value * scale : value,
        );
      }
    }
  };
  const clear = () => {
    keys.clear();
    faults?.clear();
    update();
  };
  const handle = (event: KeyboardEvent) => {
    if (physical && !event.isTrusted) return;
    if (automatic && event.code !== "Escape") return;
    if (!controls.has(event.code)) return;
    if (
      event.type === "keydown" &&
      (event.ctrlKey || event.metaKey || event.altKey)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    // A held key must not re-arm on auto-repeat after browser focus returns.
    if (event.type === "keydown" && event.repeat) return;
    if (faults && event.code.startsWith("Digit")) {
      if (event.type === "keydown") faults.add(event.code);
      else faults.delete(event.code);
      return;
    }
    if (event.type === "keydown") keys.add(event.code);
    else keys.delete(event.code);
    update();
  };
  device.installRuntime({ forceInstall: true });
  window.addEventListener("keydown", handle, true);
  window.addEventListener("keyup", handle, true);
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);
  let timer = 0,
    last = -1;
  function advance(passed: number) {
    if (!automatic || last === passed) return;
    last = passed;
    clearTimeout(timer);
    // Drive only IWER, never a native XRInputSource. Wait for observed progress.
    const drive = passed === 1 || passed === 2 || passed === 3 || passed === 7;
    right!.updateButtonValue("trigger", Number(drive));
    left!.updateButtonValue("trigger", Number(passed === 2));
    left!.updateAxes("thumbstick", 0, drive ? -1 : 0);
    right!.updateAxes("thumbstick", drive ? 1 : 0, 0);
    if (passed === 5) {
      device.updateVisibilityState("hidden");
      timer = window.setTimeout(
        () => device.updateVisibilityState("visible"),
        650,
      );
    }
    if (passed === steps.length)
      timer = window.setTimeout(
        () => left!.updateButtonValue("x-button", 1),
        550,
      );
  }
  function close() {
    clearTimeout(timer);
    window.removeEventListener("keydown", handle, true);
    window.removeEventListener("keyup", handle, true);
    window.removeEventListener("blur", clear);
    document.removeEventListener("visibilitychange", clear);
    device.uninstallRuntime();
  }
  return { close, advance };
}
