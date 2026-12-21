import type { Hands } from "./controls";
import type { RiderPanel } from "./rider-view";

// A deliberate two-handed action inside the live, visible VR preview.
// Held grips on entry, an interrupted gesture or a tracking gap cannot arm.
export class RiderTouch {
  private released = false;
  private since?: number;
  private previous = -Infinity;
  private requested = false;
  private mustRelease = true;

  reset() {
    this.released = false;
    this.since = undefined;
    this.mustRelease = true;
  }

  get blocked() { return this.mustRelease; }

  update(panel: RiderPanel | undefined, hands: Hands, now: number, neutral: boolean) {
    const { left, right } = hands;
    if (now - this.previous > 200 || now < this.previous) this.reset();
    this.previous = now;
    const a = left?.buttons[1]?.value, b = right?.buttons[1]?.value;
    if (a === undefined || b === undefined || ![a,b].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
      this.reset();
      return "Pokaż oba kontrolery Touch";
    }
    const free = a <= 0.1 && b <= 0.1;
    if (panel?.state === "armed") {
      if (neutral && free) this.mustRelease = false;
      return this.mustRelease ? "Puść chwyty i spusty · wycentruj drążki" : "";
    }
    if (panel?.state !== "ready" || !neutral || this.requested) {
      this.reset();
      return "";
    }
    if (free) this.released = true;
    if (!this.released) return "Puść oba boczne chwyty";
    if (a < 0.75 || b < 0.75) {
      if (this.since !== undefined) this.reset();
      return "Włącz jazdę · przytrzymaj oba boczne chwyty";
    }
    this.since ??= now;
    if (now - this.since < 700) return "Trzymaj oba chwyty · włączanie jazdy";
    this.requested = true;
    panel.arm();
    return "Łączenie z napędem";
  }
}
