export class SessionCheck {
  private previous?: number;
  private lastFrame = -Infinity;
  both = false;
  video = false;
  combined = false;
  movement = false;
  stop = false;

  sample(time: number, frames: number | undefined, tracked: boolean) {
    this.both ||= tracked;
    if (
      frames === undefined ||
      this.previous === undefined ||
      frames < this.previous
    ) {
      this.lastFrame = -Infinity;
    } else if (frames > this.previous) {
      this.lastFrame = time;
      this.video = true;
      this.combined ||= tracked;
    }
    this.previous = frames;
    return time - this.lastFrame < 1500;
  }

  summary() {
    return Object.entries({
      "Oba Touch": this.both,
      Obraz: this.video,
      "Obraz i Touch razem": this.combined,
      "Ruch znacznika": this.movement,
      "Przycisk B": this.stop,
    })
      .map(([label, seen]) => label + (seen ? " ✓" : " —"))
      .join("  ·  ");
  }
}
