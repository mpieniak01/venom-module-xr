// Observe the simulator. No control output and no access to the robot.
export const steps = [
  "Puść spusty i wycentruj oba drążki",
  "Prawy spust i oba drążki · lewy w przód, prawy w bok",
  "Trzymaj prawy spust i wciśnij lewy hamulec",
  "Puść tylko hamulec. Trzymaj prawy spust",
  "Puść wszystko i wycentruj drążki",
  "Uśpij i wybudź gogle",
  "Po powrocie wycentruj oba drążki",
  "Prawy spust i oba drążki · lewy w przód, prawy w bok",
];

export type TrialReport = { passed: number; auto: boolean };
export function trialLabel({ passed, auto }: TrialReport) {
  return (
    (auto ? "Autotest offline" : "Test Touch") +
    " · " +
    passed +
    "/" +
    steps.length
  );
}

type Observation = {
  time: number;
  fresh: boolean;
  tracked: boolean;
  neutral: boolean;
  forward: number;
  side: number;
  gas: number;
  brake: number;
  moving: boolean;
  status: string;
};

// The checklist and the two driving steps share the same input criteria.
export function driveChecks(
  gas: number,
  brake: number,
  forward: number,
  side: number,
) {
  return [brake <= 0.1, gas > 0.1, forward > 0.25, Math.abs(side) > 0.25];
}

export class Trial {
  passed = 0;
  get complete() {
    return this.passed === steps.length;
  }
  private hidden = false;
  private since?: number;
  private previous?: number;
  secondsLeft(time: number) {
    if (this.complete) return 0;
    if (this.passed !== 7 || this.since === undefined) return 120;
    return Math.max(1, Math.ceil((120000 - (time - this.since)) / 1000));
  }
  private frames = 0;
  private readonly auto: boolean;
  private readonly endurance: boolean;
  constructor(auto = false, endurance = false) {
    this.endurance = auto && endurance;
    this.auto = auto;
  }
  snapshot = (): TrialReport => ({ passed: this.passed, auto: this.auto });
  private reset(to: number) {
    this.passed = to;
    this.since = undefined;
    this.frames = 0;
  }
  visibility(state: XRVisibilityState) {
    if (state !== "visible") {
      this.hidden ||= state === "hidden";
      if (this.passed < 5) this.reset(0);
      else if (this.passed === 7) this.reset(6);
    } else if (this.hidden) {
      this.hidden = false;
      if (this.passed === 5) this.reset(6);
    }
  }
  sample({
    time,
    fresh,
    tracked,
    neutral,
    forward,
    side,
    gas,
    brake,
    moving,
    status,
  }: Observation) {
    const n = this.passed;
    if (this.hidden || n === 5 || n === steps.length) return;
    const gap =
      this.previous !== undefined &&
      (time < this.previous || time - this.previous > 200);
    this.previous = time;
    const interrupted =
      !tracked || gap || !Number.isFinite(gas) || !Number.isFinite(brake);
    // Losing gas between brake and lock invalidates the whole braking sequence.
    const braking = n === 2 || n === 3;
    const unrelatedStop =
      status.startsWith("STOP") &&
      status !== "STOP · hamulec" &&
      status !== "STOP · puść spusty i wycentruj drążki";
    if (
      interrupted ||
      (braking && (gas <= 0.1 || unrelatedStop || (n === 3 && moving)))
    ) {
      this.reset(n >= 6 ? 6 : n === 4 ? 4 : 0);
      return;
    }
    const combo =
      moving && driveChecks(gas, brake, forward, side).every(Boolean);
    const ok =
      n === 1 || n === 7
        ? combo
        : n === 2
          ? !moving && brake > 0.1 && status === "STOP · hamulec"
          : n === 3
            ? !moving &&
              brake <= 0.1 &&
              status === "STOP · puść spusty i wycentruj drążki"
            : neutral && !moving && status.startsWith("Gotowy");
    if (!ok) {
      const restart = (n === 1 || n === 7) && status.startsWith("STOP");
      this.reset(restart ? n - 1 : n);
      return;
    }
    if (!fresh) return;
    this.since ??= time;
    this.frames++;
    const duration =
      n === 7 && this.endurance
        ? 120000
        : n === 1 || n === 7
          ? 800
          : n === 3
            ? 600
            : 250;
    if (this.frames >= 3 && time - this.since >= duration) this.reset(n + 1);
  }
}
