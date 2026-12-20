export class SessionCheck {
  private previous?: number;
  private lastFrame = -Infinity;
  left = false;
  right = false;
  movingWithVideo = false;
  jointSamples = 0;
  dualStickSamples = 0;
  frames = 0;
  private lastSample = -Infinity;
  both = false;
  video = false;
  combined = false;
  movement = false;
  stop = false;

  sample(
    time: number,
    frames: number | undefined,
    tracked: boolean,
    moving = false,
    bothSticks = false,
  ) {
    this.both ||= tracked;
    if (time - this.lastSample > 250) this.previous = undefined;
    this.lastSample = time;
    if (
      frames === undefined ||
      this.previous === undefined ||
      frames < this.previous
    ) {
      this.lastFrame = -Infinity;
    } else if (frames > this.previous) {
      this.lastFrame = time;
      this.frames += frames - this.previous;
      if (tracked) this.jointSamples++;
      if (tracked && moving && bothSticks) this.dualStickSamples++;
      this.movingWithVideo ||= tracked && moving;
      this.video = true;
      this.combined ||= tracked;
    }
    this.previous = frames;
    return time - this.lastFrame < 1500;
  }

  summary() {
    return Object.entries({
      Lewy: this.left,
      Prawy: this.right,
      "Oba Touch": this.both,
      Obraz: this.video,
      "Obraz i Touch razem": this.combined,
      "Ruch znacznika": this.movement,
      "Przycisk B": this.stop,
      "Ruch przy obrazie": this.movingWithVideo,
      "Oba drążki z obrazem": this.dualStickSamples > 0,
    })
      .map(([label, seen]) => label + (seen ? " ✓" : " —"))
      .join("  ·  ");
  }
}
