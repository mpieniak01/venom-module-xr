import type { Hands, Pad } from "./controls";

function pad(x: number, y: number, grip: number): Pad {
  return {
    mapping: "xr-standard", axes: [0, 0, x, y],
    buttons: [0, grip, 0, 0, 0, 0].map(value => ({
      value, pressed: value > 0.1, touched: value > 0,
    })),
  };
}

// A focused PC window forwards a fresh physical key sample, including
// explicit idle (F13). Never replay a held key after a pause or arm.
export class RiderKeys {
  private last?: number;
  private since = 0;
  private code = "";
  private idle = false;
  private stopped = false;

  expired(now: number) {
    if (this.last !== undefined && (now < this.last || now - this.last >= 150))
      this.stopped = true;
    return this.stopped;
  }

  sample(code: string, now: number, ready: boolean, enabled: boolean) {
    if (this.expired(now)) return;
    this.last = now;
    if (code === "F13") {
      this.idle = true;
      this.code = "";
      return;
    }
    const grip = code === "Space";
    if (!grip && !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
      this.stopped = true;
      return;
    }
    if (this.idle) {
      this.since = now;
      this.code = (grip ? ready : enabled) ? code : "";
      this.idle = false;
    }
    if (this.code !== code || (!grip && !enabled)) this.code = "";
  }

  read(now: number): Hands {
    if (this.expired(now) || this.last === undefined) return {};
    const grip = Number(this.code === "Space");
    const arrow = !grip && now - this.since < 350 ? this.code : "";
    const x = Number(arrow === "ArrowRight") - Number(arrow === "ArrowLeft");
    const y = Number(arrow === "ArrowDown") - Number(arrow === "ArrowUp");
    // 0.79 raw = 0.75 after the stick deadzone. Preserve the USB pulse
    // ceiling of 0.45 before the Rider adapter applies its device limit.
    return { left: pad(0, y * 0.79, grip), right: pad(x * 0.79, 0, grip) };
  }
}
