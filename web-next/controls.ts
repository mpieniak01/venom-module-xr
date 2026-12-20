export type Pad = Pick<Gamepad, "axes" | "buttons" | "mapping">;
export type Hands = { left?: Pad; right?: Pad };

export function hands(
  sources: Iterable<XRInputSource>,
  tracked: (source: XRInputSource) => boolean,
): Hands {
  const result: Hands = {};
  for (const source of sources) {
    const { handedness, gamepad, hand } = source;
    if (
      hand ||
      !gamepad ||
      gamepad.mapping !== "xr-standard" ||
      !tracked(source)
    )
      continue;
    if (handedness === "left" || handedness === "right")
      result[handedness] = gamepad;
  }
  return result;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
function axis(value = 0) {
  if (!Number.isFinite(value) || Math.abs(value) <= 0.16) return 0;
  return Math.sign(value) * Math.min(1, (Math.abs(value) - 0.16) / 0.84);
}

export function stick(pad?: Pad) {
  return [axis(pad?.axes[2]), -axis(pad?.axes[3])];
}

// Local virtual coordinates only. No robot, transport, or callback references.
export class Simulator {
  x = 0;
  y = 0;
  heading = 0;
  distance = 2.45;
  height = 0;
  moving = false;
  ready = false;
  private resetHeld = false;

  step({ left, right }: Hands, seconds: number) {
    this.moving = false;
    if (
      !left ||
      !right ||
      !Number.isFinite(seconds) ||
      seconds > 0.2 ||
      seconds < 0
    ) {
      this.ready = false;
      return;
    }
    const trigger = (right.buttons[0]?.value ?? 0) > 0.55;
    const stop = right.buttons[5]?.pressed;
    const reset = !!right.buttons[4]?.pressed;
    if (reset && !this.resetHeld) {
      this.x = this.y = this.heading = this.height = 0;
      this.distance = 2.45;
    }
    this.resetHeld = reset;
    if (reset || stop) {
      this.ready = false;
      return;
    }
    const [pan, lift] = stick(right);
    this.distance = clamp(this.distance + pan * seconds, 1.8, 3.8);
    this.height = clamp(this.height + lift * seconds * 0.6, -0.65, 0.65);
    const [turn, speed] = stick(left);
    if (!trigger) {
      this.ready = true;
      return;
    }
    if (!this.ready) return;
    this.moving = !!(speed || turn);
    this.heading += turn * seconds * 2;
    this.x = clamp(this.x + Math.sin(this.heading) * speed * seconds, -1, 1);
    this.y = clamp(this.y + Math.cos(this.heading) * speed * seconds, -1, 1);
  }
}
