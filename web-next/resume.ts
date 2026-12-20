// Offline only. Times use the browser monotonic clock, never server wall time.
type Expiry = {
  at: number;
  age: number;
  gap: number;
  wait: number;
  render: number;
  video: number;
  late: boolean;
};
export type ResumeReport = {
  renderMax: number;
  videoMax: number;
  replyMax: number;
  gapMax: number;
  replies: number;
  expired: number;
  events: Expiry[];
};
const ms = (value: number) => Math.round(Math.max(0, value));

export class ResumeProbe {
  private start?: number;
  private render = 0;
  private video = 0;
  private frame?: number;
  private interval = 0;
  private report?: ResumeReport;

  resume(now: number, frame?: number) {
    this.start = this.render = this.video = now;
    this.frame = frame;
    this.interval = 0;
    this.report = {
      renderMax: 0,
      videoMax: 0,
      replyMax: 0,
      gapMax: 0,
      replies: 0,
      expired: 0,
      events: [],
    };
  }
  hide() {
    this.start = undefined;
  }
  sample(now: number, frame?: number) {
    const r = this.report;
    if (!r || this.start === undefined) return;
    this.interval = ms(now - this.render);
    r.renderMax = Math.max(r.renderMax, this.interval);
    this.render = now;
    r.videoMax = Math.max(r.videoMax, ms(now - this.video));
    if (frame !== undefined && frame !== this.frame) {
      this.frame = frame;
      this.video = now;
    }
  }
  send(sent: number, prior: number) {
    if (this.report && this.start !== undefined && prior >= this.start)
      this.report.gapMax = Math.max(this.report.gapMax, ms(sent - prior));
  }
  reply(now: number, sent: number) {
    const r = this.report;
    if (!r || this.start === undefined || sent < this.start) return;
    r.replies++;
    r.replyMax = Math.max(r.replyMax, ms(now - sent));
  }
  // Record only interrupted movement, never the expected STOP while hidden.
  expire(
    now: number,
    issued: number,
    sent: number,
    pending: boolean,
    late: boolean,
  ) {
    const r = this.report;
    if (!r || this.start === undefined || issued < this.start) return;
    r.expired++;
    if (r.events.length === 3) r.events.shift();
    r.events.push({
      at: ms(now - this.start),
      age: ms(now - issued),
      gap: ms(sent - issued),
      wait: pending ? ms(now - sent) : 0,
      render: Math.max(this.interval, ms(now - this.render)),
      video: ms(now - this.video),
      late,
    });
  }
  snapshot = () => this.report;
}
