import type { Hands, Simulator } from "./controls";
import { RiderDemoSession } from "./rider-demo";
import { liveErrors, RiderLiveSession, type RiderReport } from "./rider-live";

export type RiderPanel = {
  arm: () => void;
  stop: () => void;
  state: "waiting" | "ready" | "arming" | "armed" | "closed";
};

// Decoded frames clock the image. Only live input can renew a command.
export class RiderView {
  readonly canvas = document.createElement("canvas");
  private readonly client: RiderLiveSession | RiderDemoSession;
  private readonly live?: RiderLiveSession;
  private arming = false;
  private neutral = false;
  private state?: RiderPanel["state"];
  private readonly context = this.canvas.getContext("2d")!;
  private next?: number;
  private active = false;
  private closed = false;
  private closing?: Promise<void>;
  private viewFailure = "";
  private lastId?: string;
  private expires = 0;
  frames = 0;
  renderTicks = 0;
  renderedFrames = 0;
  private lastRendered = 0;

  rendered(frame: number | undefined) {
    this.renderTicks++;
    if (frame !== undefined && frame > this.lastRendered) {
      this.lastRendered = frame;
      this.renderedFrames++;
    }
  }

  width = 0;
  height = 0;
  error = "";

  constructor(
    private readonly faults: Set<string>,
    private readonly panel?: (value: RiderPanel) => void,
    private readonly direct?: "pc" | "touch",
    private readonly directSight = false,
    visionPreview = false,
  ) {
    if (panel) this.live = new RiderLiveSession(false, undefined, directSight && direct === "pc", visionPreview);
    this.client = this.live ?? new RiderDemoSession();
    this.canvas.width = 800;
    this.canvas.height = 600;
  }

  get permitted() {
    return !this.live || (this.live.armed && !this.arming);
  }

  private notify() {
    const state = this.closed ? "closed" : this.arming ? "arming" : this.live?.armed ? "armed" :
      this.connected && this.neutral ? "ready" : "waiting";
    if (this.panel && this.state !== state) {
      this.state = state;
      this.panel({ state, arm: () => void this.arm(), stop: () => this.emergencyStop() });
    }
  }

  private async arm(operatorDrive = false) {
    if (!this.live || !this.observationReady || this.arming || this.live.armed || document.hidden) return;
    if (this.direct ? !operatorDrive : !this.neutral) return;
    this.arming = true;
    this.notify();
    try {
      await this.live.arm();
      this.neutral = false;
    } catch (error) {
      this.liveFailure(error);
    } finally {
      this.arming = false;
      this.notify();
    }
  }

  private liveFailure(error: unknown) {
    const key = error instanceof Error ? error.message.replace(/^rider_live_/, "") : "";
    this.fail(liveErrors[this.live?.failure || key] || "błąd połączenia z Rider-Pi", "media");
  }

  get report(): RiderReport | undefined {
    const report = this.live?.report;
    if (report && this.viewFailure && !report.error) {
      return { ...report, state: "error", error: this.viewFailure };
    }
    return report;
  }

  get accepted() {
    return this.client.accepted;
  }

  private get observationReady() {
    return this.connected || (this.directSight && this.direct === "pc" && !this.closed && this.frames > 0);
  }

  get connected() {
    return !this.closed && this.frames > 0 && performance.now() < this.expires;
  }

  async start() {
    try {
      await this.client.open();
      if (this.closed) return;
      await this.read();
    } catch (error) {
      if (this.live) return this.liveFailure(error);
      const reasons: Record<string, string> = {
        rider_demo_not_selected: "wybierz symulację DemoPi w panelu Rider",
        rider_demo_not_ready: "panel DemoPi zajęty lub niegotowy",
        rider_demo_session_changed: "zmiana sesji DemoPi",
        rider_demo_unsupported: "brak obsługi sterowania analogowego",
        rider_demo_clock: "opóźnienie synchronizacji DemoPi",
        rider_demo_unconfirmed: "brak potwierdzenia DemoPi",
      };
      this.fail((error instanceof Error && reasons[error.message]) || "błąd połączenia z DemoPi");
    }
  }

  private async read() {
    if (this.closed) return;
    try {
      if (!this.faults.has("Digit1")) {
        const { blob, id, expiresAt } = await this.client.frame();
        if (id !== this.lastId && !this.closed) {
          let image: ImageBitmap;
          try {
            image = await createImageBitmap(blob);
          } catch (error) {
            // Skip a truncated JPEG without refreshing the displayed frame.
            // In camera mode update() still enforces the last good deadline.
            if (!this.live || !this.frames || !(error instanceof DOMException) ||
                error.name !== "InvalidStateError") throw error;
            if (!this.closed) this.next = window.setTimeout(() => void this.read(), 60);
            return;
          }
          try {
            // Decoding must not extend the lifetime of a frame.
            const expires = expiresAt;
            if (!this.closed && !this.faults.has("Digit1") && performance.now() < expires) {
              const { width, height } = this.canvas;
              const scale = Math.min(width / image.width, height / image.height);
              const w = scale * image.width, h = scale * image.height;
              this.context.fillRect(0, 0, width, height);
              this.context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
              this.width = image.width;
              this.height = image.height;
              this.lastId = id;
              this.expires = expires;
              this.frames++;
            }
          } finally {
            image.close();
          }
        }
      }
      if (!this.closed) this.next = window.setTimeout(() => void this.read(), 60);
    } catch (error) {
      if (this.live) return this.liveFailure(error);
      this.fail("utrata obrazu DemoPi");
    }
  }

  release() {
    if (!this.active) return;
    this.active = false;
    void this.client.release().catch(() => this.fail("brak potwierdzenia hamowania"));
  }

  update(sim: Simulator, hands: Hands) {
    if (hands.right?.buttons[5]?.pressed) this.emergencyStop();
    if (this.live) {
      this.neutral = sim.guard.neutral;
      if (this.live.failure) this.liveFailure(undefined);
      if ((this.arming || this.live.armed) && !this.observationReady && !this.live.waitingBetweenMoves)
        this.fail("utrata obrazu", "stale_frame");
      this.notify();
      if (!this.closed && this.direct && !this.permitted) {
        // A direction alone starts motion after initial neutral.
        // Never queue a direction while waiting for Pi. Only a later XR frame
        // with live operator input can issue the first hold.
        if (!this.observationReady || document.hidden) {
          sim.pause("brak obrazu");
          return "Czekam na aktualny obraz Rider-Pi";
        }
        if (!this.arming && sim.ready && sim.requested) void this.arm(true);
        if (this.arming) return "Łączenie z napędem";
        if (this.neutral && sim.guard.status.startsWith("Gotowy")) return this.direct === "pc"
          ? "Gotowy · W/S jazda lub ←/→ obrót"
          : "Gotowy · wychyl drążek";
        return sim.ready && sim.guard.status === "Przyspieszenie aktywne"
          ? (this.direct === "pc" ? "Wybierz kierunek W/S lub ←/→" : "Wychyl drążek, aby ruszyć") : sim.guard.status;
      }
      if (!this.closed && !this.permitted) {
        sim.pause("podgląd");
        return this.arming ? "Łączenie z napędem" : !this.connected ? "Czekam na obraz" :
          this.neutral ? "Podgląd · napęd wyłączony" : "Puść spusty i wycentruj drążki";
      }
    }
    if (this.live && this.active && (!hands.left || !hands.right)) this.fail("brak kontrolera", "controller_lost");
    if (this.closed || !this.observationReady || !sim.moving) {
      this.release();
      return this.error || sim.guard.status;
    }
    this.active = true;
    void this.client.drive(sim.speed, sim.spin).catch(error => {
      if (this.live) this.liveFailure(error);
      else this.fail("błąd sterowania DemoPi");
    });
    if (!this.live) return "Ruch wirtualny";
    return this.live.holdConfirmed ? "Pi potwierdził polecenie" : "Czekam na potwierdzenie Pi";
  }

  emergencyStop() {
    this.fail("zatrzymano sterowanie");
  }

  private fail(reason: string, code = "") {
    if (this.closed) return;
    this.error = "STOP · " + reason;
    this.viewFailure = code;
    void this.close();
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    this.active = false;
    clearTimeout(this.next);
    this.closing = this.client.close().catch(() => {
      this.error = this.live ? "STOP · " + (liveErrors[this.live.failure] || "sprawdź napęd i kamerę przy robocie")
        : "STOP · brak potwierdzenia DemoPi";
    });
    this.notify();
    return this.closing;
  }
}
