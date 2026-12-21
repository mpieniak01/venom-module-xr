export type Pad = Pick<Gamepad, "axes" | "buttons" | "mapping">;
export type Hands = { left?: Pad; right?: Pad };

export function hands(
  sources: Iterable<XRInputSource>,
  tracked: (source: XRInputSource) => boolean,
): Hands {
  // XRSession.inputSources and the current frame pose define presence.
  // Gamepad.connected alone is unreliable for XR (including IWER).
  const result: Hands = {};
  let seen = 0;
  for (const source of sources) {
    const { handedness, gamepad, hand } = source;
    if (
      (handedness !== "left" && handedness !== "right") ||
      hand ||
      !gamepad ||
      gamepad.mapping !== "xr-standard" ||
      !Number.isFinite(gamepad.axes[2]) || !Number.isFinite(gamepad.axes[3]) ||
      !gamepad.buttons[0] || !gamepad.buttons[4] || !gamepad.buttons[5] ||
      !tracked(source)
    )
      continue;
    // During a source replacement do not select a controller by list order.
    const bit = handedness === "left" ? 1 : 2;
    if (seen & bit) delete result[handedness];
    else result[handedness] = gamepad;
    seen |= bit;
  }
  return result;
}

export function touchLoss(input: Hands) {
  if (!input.left && !input.right) return "STOP · brak obu Touch";
  if (!input.left) return "STOP · brak lewego Touch";
  if (!input.right) return "STOP · brak prawego Touch";
  return "";
}

export type InputMode = "touch" | "keyboard" | "usb" | "autoVR" | "autoPC";
export const inputLabels: Record<InputMode, string> = {
  touch: "VR · Touch",
  keyboard: "PC · klawiatura",
  usb: "VR · klawiatura USB",
  autoVR: "VR · test automatyczny",
  autoPC: "PC · test automatyczny",
};

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
function axis(value = 0) {
  if (!Number.isFinite(value) || Math.abs(value) <= 0.16) return 0;
  return Math.sign(value) * Math.min(1, (Math.abs(value) - 0.16) / 0.84);
}

export function stick(pad?: Pad) {
  return [axis(pad?.axes[2]), -axis(pad?.axes[3]) || 0];
}

// A full stick sets cruising speed. Boost is continuous through its deadzone
// and reaches 80% at half travel. The device adapter applies its own ceiling.
export function driveScale(trigger: number) {
  if (!Number.isFinite(trigger) || trigger < 0 || trigger > 1) return 0;
  if (trigger <= 0.1) return 0.6;
  return trigger < 0.5 ? 0.6 + (trigger - 0.1) * 0.5 : 0.6 + trigger * 0.4;
}

function ramp(previous: number, target: number, seconds: number) {
  // Never coast after centering or cross directly into the opposite direction.
  if (!target || previous * target < 0) return 0;
  const delta = seconds * (Math.abs(target) > Math.abs(previous) ? 5 : 8);
  return clamp(target, previous - delta, previous + delta);
}

export type Feed = {
  time: number;
  frame: number | undefined;
  connected: boolean;
};

export class SafetyGate {
  private readonly requireFeed: boolean | "direct";
  constructor(requireFeed: boolean | "direct" = true) {
    this.requireFeed = requireFeed;
  }
  status = "Czekam na obraz";
  private released = false;
  private armed = false;
  private frame?: number;
  private changedAt = 0;

  get neutral() {
    return this.released && !this.armed;
  }
  stop(reason: string) {
    this.status = "STOP · " + reason;
    this.released = this.armed = false;
    return false;
  }

  allow({ left, right }: Hands, seconds: number, feed?: Feed, pivot = stick(right)[0]) {
    if (!left || !right) return this.stop("brak kontrolera");
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 0.2)
      return this.stop("przerwa XR");
    if (this.requireFeed && !feed?.connected) return this.stop("brak połączenia");
    if (this.requireFeed === true && feed) {
      const { frame, time } = feed;
      if (
        !Number.isFinite(time) ||
        frame === undefined ||
        !Number.isFinite(frame) ||
        frame <= 0
      )
        return this.stop("brak obrazu");
      const expired =
        this.frame !== undefined &&
        (time - this.changedAt >= 300 ||
          time < this.changedAt ||
          frame < this.frame);
      if (frame !== this.frame) {
        this.frame = frame;
        this.changedAt = time;
      }
      if (expired) return this.stop("obraz zatrzymany");
    }
    if (right.buttons[5]?.pressed || right.buttons[4]?.pressed)
      return this.stop("przycisk");
    const gas = right.buttons[0]?.value,
      brake = left.buttons[0]?.value;
    if (![gas, brake].every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
      return this.stop("brak spustu");
    if (brake > 0.1) return this.stop("hamulec");
    if (![left.axes[2], left.axes[3], right.axes[2], right.axes[3]]
        .every(v => Number.isFinite(v) && Math.abs(v) <= 1))
      return this.stop("brak danych sterowania");
    const direction = stick(left).some(Boolean) || !!pivot;
    if (!this.released) {
      if (gas > 0.1 || direction || stick(right).some(Boolean))
        return this.stop("puść spusty i wycentruj drążki");
      this.released = true;
    }
    this.armed = direction || gas > 0.1;
    if (!this.armed) {
      this.status = "Gotowy · wychyl drążek";
      return false;
    }
    this.status = gas > 0.1 ? "Przyspieszenie aktywne" : "Jazda";
    return true;
  }
}

// Offline capabilities, not a discovery result from a connected robot.
export const profiles = {
  sim: {
    name: "Tor swobodny",
    drive: "Jazda po łuku",
    turn: "Obrót w miejscu",
    head: "Głowa w ruchu",
    gas: "Przyspieszenie 60–100%",
  },
  loona: {
    name: "Loona",
    drive: "Przód i tył",
    turn: "Skręt impulsowy",
    head: "Głowa na postoju",
    gas: "Przyspieszenie 60–100%",
  },
  rider: {
    name: "Rider-Pi",
    drive: "Przód, tył i łuki",
    turn: "Obrót w miejscu",
    head: "Brak osi głowy",
    gas: "Przyspieszenie 60–100%",
  },
} as const;
export type Robot = keyof typeof profiles;
export const robots = Object.keys(profiles) as Robot[];

// An edge-triggered left-stick click at rest opens or confirms the selector.
// The stick must return to center before the next selection.
export class ProfilePicker {
  choice?: Robot;
  private clicked = true;
  private centered = true;
  update(input: Hands, current: Robot, ready: boolean): Robot {
    const { left, right } = input;
    const pressed = !!left?.buttons[3]?.pressed;
    const click = pressed && !this.clicked;
    this.clicked = pressed;
    if (
      !left ||
      !right ||
      right.buttons[4]?.pressed ||
      right.buttons[5]?.pressed
    ) {
      this.choice = undefined;
      this.clicked = true;
      return current;
    }
    const [x, y] = stick(left);
    const idle =
      left.buttons[0]?.value <= 0.1 &&
      right.buttons[0]?.value <= 0.1 &&
      !stick(right).some(Boolean);
    if (!this.choice) {
      if (click && ready && idle && !x && !y) {
        this.choice = current;
        this.centered = true;
      }
    } else if (idle && !x && !y) {
      this.centered = true;
      if (click) {
        const selected = this.choice;
        this.choice = undefined;
        return selected;
      }
    } else if (idle && this.centered && Math.abs(x) > 0.45) {
      this.choice =
        robots[
          (robots.indexOf(this.choice) + Math.sign(x) + robots.length) %
            robots.length
        ];
      this.centered = false;
    }
    return current;
  }
}

// Virtual pose only. No robot transport.
export class Simulator {
  x = 0;
  y = 0;
  heading = 0;
  pitch = 0;
  headActive = false;
  readonly distance = 2.45;
  readonly height = 0;
  moving = false;
  ready = false;
  requested = false;
  speed = 0;
  spin = 0;
  robot: Robot = "sim";
  // The offline Loona fixture still represents discrete panel commands.
  continuousSteering = false;
  transition = false;
  // Signed current command before transport acknowledgement. With no grant
  // the simulated pose stays still and the ramp never accumulates.
  command = 0;
  private driving = false;
  private tilting = false;
  select(robot: Robot) {
    this.robot = robot;
    this.x = this.y = this.heading = this.pitch = 0;
    this.pause("zmiana profilu");
  }
  pause(reason: string) {
    this.transition = this.tilting = false;
    this.command = 0;
    this.headActive = false;
    this.ready = this.moving = this.requested = false;
    this.speed = this.spin = 0;
    this.guard.stop(reason);
  }
  readonly guard: SafetyGate;
  constructor(guard = new SafetyGate(false)) {
    this.guard = guard;
  }
  step({ left, right }: Hands, seconds: number, feed?: Feed, permitted = true) {
    this.headActive = false;
    this.moving = this.requested = false;
    this.speed = this.spin = 0;
    const previous = this.command;
    this.command = 0;
    const [horizontal, vertical] = stick(right);
    const centerHead = !!right?.buttons[3]?.pressed;
    // Keep a tilt gesture on the camera axis until the thumb returns home.
    // Residual sideways travel during release must never start a pivot.
    this.tilting = this.robot !== "rider" && (centerHead ||
      (!!(horizontal || vertical) && (this.tilting || Math.abs(vertical) >= Math.abs(horizontal))));
    const pivot = this.tilting ? 0 : horizontal;
    const lift = this.tilting ? vertical : 0;
    this.ready = this.guard.allow({ left, right }, seconds, feed, pivot);
    if (!this.ready && !this.guard.neutral) this.transition = false;
    if (!left || !right || right.buttons[5]?.pressed) return;
    if (right.buttons[4]?.pressed) {
      this.x = this.y = this.heading = 0;
      if (!this.continuousSteering) this.pitch = 0;
      return;
    }
    if (!this.ready && !this.guard.neutral) return;
    const [steer, drive] = stick(left);
    const free = this.robot === "sim";
    const analog = free || this.robot === "rider" || this.continuousSteering;
    if (free || (this.robot === "loona" && (analog || this.guard.neutral))) {
      this.headActive = !!(lift || right.buttons[3]?.pressed);
      if (right.buttons[3]?.pressed) this.pitch = 0;
      else this.pitch = clamp(this.pitch + lift * seconds * 45, -30, 30);
    }
    if (!analog && this.ready && steer && drive) {
      // The discrete training fixture cannot represent an arc. Ignore only
      // this sample, so the next valid direction works with the same throttle.
      this.guard.status = "Trening Loony · wybierz prostą lub obrót";
      return;
    }
    if (!this.ready) return;
    const scale = driveScale(right.buttons[0].value);
    // Resolve simultaneous sticks from this frame alone. Left drives an
    // arc, right pivots as soon as longitudinal input returns to zero.
    const target = drive || pivot;
    const sameMode = this.driving === !!drive;
    this.driving = !!drive;
    this.command = ramp(permitted && sameMode ? previous : 0, target * scale, seconds);
    this.requested = !!this.command;
    if (!this.requested) {
      if (target) this.guard.status = "STOP · zmiana kierunku";
      else if (steer) this.guard.status = "Wychyl lewy drążek w przód lub w tył";
      return;
    }
    if (!permitted) {
      this.guard.status = "Czekam na potwierdzenie ruchu";
      return;
    }
    this.speed = drive ? this.command : 0;
    this.spin = drive ? steer * Math.abs(this.speed) : this.command;
    this.moving = true;
    this.heading += this.spin * seconds * 2;
    this.x = clamp(
      this.x + Math.sin(this.heading) * this.speed * seconds,
      -1,
      1,
    );
    this.y = clamp(
      this.y + Math.cos(this.heading) * this.speed * seconds,
      -1,
      1,
    );
  }
}
