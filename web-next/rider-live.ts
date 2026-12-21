// Use the manual panel contract. Pi owns motion limits, ramps and the hold watchdog.
const base = "/api/v1/rider";
const frameLimit = 300;
const scale = 0.25;
const inputLimit = 200; // Same maximum XR gap as SafetyGate.
type Direction = "forward" | "backward" | "left" | "right";
export type RiderReport = {
  panel: string;
  state: "preview" | "arming" | "armed" | "stopped" | "closed" | "error";
  arm: number;
  hold: Record<Direction, number>;
  release: number;
  stop: number;
  error: string;
};

export const liveErrors: Record<string, string> = {
  controller_lost: "utrata kontrolera",
  media: "błąd odczytu obrazu",
  not_selected: "wybierz fizyczny Rider-Pi w panelu Rider",
  not_ready: "Pi nie potwierdził gotowości napędu",
  not_ready_status: "brak danych sterowania lub ustawień Pi",
  not_ready_device: "nie potwierdzono fizycznego Rider-Pi",
  not_ready_stale: "nieaktualny stan napędu na Pi",
  not_ready_busy: "inny panel steruje Riderem",
  not_ready_state: "Pi nie potwierdził rozbrojenia napędu",
  not_ready_moving: "Pi nie potwierdził postoju",
  not_ready_hardware: "sprzęt napędu nie zgłosił gotowości",
  session_changed: "zmiana urządzenia lub sesji",
  unsupported: "brak obsługi sterowania analogowego",
  clock: "opóźnienie synchronizacji z robotem",
  unconfirmed: "brak potwierdzenia polecenia",
  stop_unconfirmed: "sprawdź zatrzymanie przy robocie",
  camera_cleanup: "kamera nie potwierdziła zamknięcia",
  transport: "brak połączenia z Rider-Pi",
  camera_unknown: "nieznany stan kamery",
  stale_frame: "obraz nieaktualny lub zmienione źródło",
  stale_ack: "wygasło potwierdzenie polecenia",
  timeout: "przekroczony czas odpowiedzi Rider-Pi",
  stale_input: "wygasło sterowanie",
  ownership: "utrata kontroli nad napędem",
  rejected: "robot odrzucił polecenie",
  stale_sequence: "Pi odrzuciło starsze polecenie jazdy",
  http_409: "Rider odrzucił żądanie · sprawdź stan panelu",
  http_503: "kamera lub urządzenie niedostępne",
};

class RiderFault extends Error {
  constructor(code: string) { super("rider_live_" + code); }
}
class StaleHold extends RiderFault {
  seq: number;
  constructor(seq: number) {
    super("stale_sequence");
    this.seq = seq;
  }
}
type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields =>
  value && typeof value === "object" ? value as Fields : {};
const bodyOf = (value: unknown) => fields(fields(value).data ?? value);
function check(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new RiderFault(reason);
}
function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** One device session. Preview never arms, and a fault requires a new activation. */
export class RiderLiveSession {
  private readonly transport: typeof fetch;
  private readonly previewOnly: boolean;
  private readonly panel = crypto.randomUUID();
  private session = "";
  private device = "";
  private generation = "";
  private revision = 0;
  private seq = 0;
  private ttl = 500;
  private renewal = 0;
  private timeout = 0;
  private clock = 0;
  private cameraOwned = false;
  private armRequested = false;
  private armSent = false;
  private ready = false;
  private ended = false;
  private opening?: Promise<void>;
  private releasing?: { seq: number; done: Promise<void> };
  private stopping?: Promise<void>;
  private closing?: Promise<void>;
  private reading?: Promise<void>;
  private origin = "";
  private lastFrame = 0;
  private expiresAt = -Infinity;
  private gesture?: Fields & { direction: Direction };
  private desired?: Direction;
  private confirmed?: Direction;
  private renewed = -Infinity;
  private lastInput = -Infinity;
  private watchdog?: ReturnType<typeof setTimeout>;
  private pending = 0;
  private fault = "";
  private readonly counts = {
    arm: 0, hold: { forward: 0, backward: 0, left: 0, right: 0 }, release: 0, stop: 0,
  };

  private readonly directSight: boolean;
  private readonly visionPreview: boolean;

  constructor(previewOnly: boolean, transport: typeof fetch = fetch, directSight = false, visionPreview = false) {
    this.directSight = directSight;
    this.visionPreview = visionPreview;
    this.previewOnly = previewOnly !== false;
    this.transport = (...args) => transport(...args);
  }

  get armed() { return this.ready && !this.ended; }

  get failure() { return this.fault; }

  get accepted() {
    const { forward, backward, left, right } = this.counts.hold;
    return forward + backward + left + right;
  }

  get report(): RiderReport {
    const state = this.fault ? "error" : this.counts.stop ? "stopped" : this.ended ? "closed" :
      this.ready ? "armed" : this.armRequested ? "arming" : "preview";
    // Never persist the session token, full holder ID, request IDs or exception text.
    return {
      panel: this.panel.slice(0, 8), state, error: this.fault,
      ...this.counts, hold: { ...this.counts.hold },
    };
  }

  private recordFailure(error: unknown) {
    if (this.ended || this.fault) return;
    this.fault = error instanceof RiderFault ? error.message.slice("rider_live_".length) :
      error instanceof Error && error.name === "TimeoutError" ? "timeout" : "transport";
  }

  // A delayed ACK from a released gesture or another direction is not current.
  get holdConfirmed() {
    return this.armed && !!this.gesture && this.confirmed === this.desired;
  }

  private async request(path: string, body?: Fields, timeout = 5000) {
    const headers = new Headers();
    if (path !== "/config") {
      check(this.session, "no_session");
      headers.set("X-Rider-Session", this.session);
      headers.set("X-Rider-Device-Session", this.session);
    }
    if (body) headers.set("Content-Type", "application/json");
    const stop = body?.action === "stop";
    const response = await this.transport(base + path, {
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      redirect: "error", cache: "no-store", headers, keepalive: stop,
      signal: AbortSignal.timeout(path === "/control" && !stop ? this.ttl : timeout),
    });
    if (response.status === 409 && path === "/control" && body?.mode === "hold") {
      const detail = fields(fields(await response.json().catch(() => null)).detail);
      const ack = fields(fields(detail.details).ack);
      if (detail.code === "stale_sequence" && ack.reason === "stale_sequence" &&
        ack.status === "rejected" && ack.accepted === false && ack.action === "move" &&
        ack.source === "manual" && ack.panel_id === this.panel && ack.request_id === body.request_id &&
        ack.command_generation === this.generation && ack.generation === this.generation &&
        ack.seq === body.seq && positive(body.seq)) {
        throw new StaleHold(body.seq);
      }
    }
    check(response.ok, "http_" + response.status);
    return response;
  }

  private async json(path: string, body?: Fields) {
    const result = await (await this.request(path, body)).json();
    const data = bodyOf(result);
    check(result.ok !== false && data.ok !== false && !data.error, "rejected");
    return data;
  }

  async open() {
    check(!this.opening && !this.ended, "closed");
    this.opening = this.activate();
    try {
      await this.opening;
    } catch (error) {
      this.recordFailure(error);
      await this.close();
      throw error;
    }
  }

  private async status(section: string) {
    const status = await this.json("/status?section=" + section);
    const connection = fields(status.connection);
    check(!this.ended && connection.session === this.session &&
      connection.device_id === this.device && connection.mode === "device" &&
      connection.configured === true, "session_changed");
    return status;
  }

  private async activate() {
    const config = await this.json("/config");
    check(!this.ended && config.device_guard_version === 1 &&
      typeof config.session === "string" && config.session &&
      config.device_id === "rider-pi" &&
      Array.isArray(config.devices) && config.devices.some(
        d => d.id === config.device_id && d.mode === "device"), "not_selected");
    this.session = config.session;
    this.device = config.device_id;
    const status = await this.status("control");
    const camera = fields(bodyOf(status.telemetry).camera);
    const activity = fields(camera.activity), on = activity.on;
    // After shutdown, stale refers to the previous capture, not to the
    // service state. Never reuse that image, wait for a fresh camera frame.
    check(typeof on === "boolean" && !camera.offline && !activity.error &&
      (!camera.stale || (!on && activity.service_running === false)), "camera_unknown");
    if (!on) {
      // Pi can start preview even if we lose its reply.
      this.cameraOwned = true;
      await this.json("/goal/s2_camera_preview", { enabled: true });
    }
    check(!this.ended, "closed");
  }

  // Keep the actual camera deadline for rendering. In direct view the
  // operator, not the JPEG clock, supplies the continuing motion samples.
  private get motionImageDeadline() {
    return this.directSight && this.lastFrame ? Infinity : this.expiresAt;
  }

  get waitingBetweenMoves() {
    return this.armed && !this.gesture && !this.pending && this.counts.release > 0;
  }

  async arm() {
    check(!this.ended && !this.previewOnly && !this.armRequested, "not_ready");
    this.armRequested = true;
    try {
      const start = performance.now();
      check(start < this.motionImageDeadline, "stale_frame");
      const status = await this.status("navigation");
      this.configure(status, start);
      check(!this.ended && performance.now() < this.motionImageDeadline, "stale_frame");
      this.armSent = true;
      await this.command({
        action: "arm", owner: "manual", arming_mode: "operator",
        operator_consent: true, operator_plan: "Venom XR Rider-Pi manual",
      });
      check(!this.ended && performance.now() < this.motionImageDeadline, "stale_frame");
      this.ready = true;
    } catch (error) {
      this.recordFailure(error);
      await this.stop();
      throw error;
    }
  }

  private configure(status: Fields, start: number) {
    const control = bodyOf(status.control), safety = fields(control.safety);
    const settings = bodyOf(status.settings), modes = fields(settings.control_modes);
    check(!fields(status.errors).control && !fields(status.errors).settings, "not_ready_status");
    check(safety.simulated === false, "not_ready_device");
    check(safety.stale === false, "not_ready_stale");
    check(!safety.owner && !fields(safety.panel_control).holder, "not_ready_busy");
    check(safety.state === "DISARMED", "not_ready_state");
    check(safety.moving === false, "not_ready_moving");
    check(safety.hardware_ready === true, "not_ready_hardware");
    check(safety.ready === true && fields(safety.panel_control).version === 1 &&
      typeof safety.generation === "string" && safety.generation &&
      Number.isSafeInteger(safety.last_seq) && Number.isSafeInteger(settings.revision),
      "not_ready");
    check(modes.analog_hold_version === 1 && modes.in_place_turn_version === 1 &&
      positive(modes.request_ttl_ms) && modes.request_ttl_ms <= 500 &&
      positive(modes.hold_renewal_ms) && positive(modes.hold_timeout_ms) &&
      modes.hold_renewal_ms < modes.hold_timeout_ms && modes.hold_timeout_ms <= 500,
      "unsupported");
    this.generation = safety.generation;
    this.revision = Number(settings.revision);
    this.seq = Math.max(0, Number(safety.last_seq));
    this.ttl = modes.request_ttl_ms;
    this.renewal = modes.hold_renewal_ms;
    this.timeout = modes.hold_timeout_ms;
    check(typeof control.server_time === "number" &&
      Number.isFinite(control.server_time) && performance.now() - start < this.ttl, "clock");
    this.clock = control.server_time * 1000 - performance.now();
  }

  private async command(intent: Fields) {
    const request_id = crypto.randomUUID();
    const stop = intent.action === "stop";
    const seq = stop ? undefined : ++this.seq;
    const sentAt = performance.now();
    const response = await this.json("/control", {
      ...intent, request_id, source: "manual", execution_context: "panel",
      ...(!stop && {
        generation: this.generation, seq, panel_id: this.panel,
        ts: (sentAt + this.clock) / 1000, ttl_ms: this.ttl,
        settings_revision: this.revision,
      }),
    });
    const ack = fields(response.ack), safety = fields(response.safety);
    check(response.confirmed === true && response.pending === false &&
      ack.request_id === request_id && ack.action === intent.action && ack.source === "manual" &&
      ack.accepted === true && ack.status === "executed" &&
      ack.physical_completion === "unverified", "unconfirmed");
    if (stop) {
      check(safety.state === "DISARMED", "stop_unconfirmed");
      this.counts.stop++;
      return;
    }
    // A reply after STOP or the command TTL cannot change the terminal report.
    if (this.ended) return;
    check(performance.now() - sentAt < this.ttl, "stale_ack");
    check(ack.command_generation === this.generation && ack.seq === seq &&
      ack.panel_id === this.panel && ack.generation === safety.generation &&
      safety.generation === this.generation && safety.state === "ARMED" &&
      safety.owner === "manual" && safety.execution_context === "panel" &&
      safety.arming_mode === "operator" && safety.can_move === true &&
      fields(safety.panel_control).holder === this.panel, "ownership");
    if (intent.action === "arm") this.counts.arm++;
    else if (intent.mode === "release") this.counts.release++;
    else if (intent.mode === "hold") {
      const direction = intent.direction as Direction;
      this.counts.hold[direction]++;
      if (this.gesture?.direction === direction) this.confirmed = direction;
    }
  }

  frame() {
    const read = this.readFrame();
    this.reading = read.then(() => undefined, () => undefined);
    return read;
  }

  private async fetchFrame(deadline: number) {
    // Retry only the camera GET. Never resend a failed control request.
    while (!this.ended && (performance.now() < deadline || (this.directSight && this.lastFrame))) {
      const start = performance.now();
      const timeout = this.lastFrame ? frameLimit : Math.max(1, Math.ceil(deadline - start));
      try {
        const response = await this.request(this.visionPreview ? "/camera/raw?vision=1" : "/camera/raw", undefined, timeout);
        return await this.decodeFrame(start, response);
      } catch (error) {
        const temporary = error instanceof Error && (error.message === "rider_live_http_503" ||
          error.name === "TimeoutError" || error instanceof TypeError);
        if (!temporary || this.ended || !this.canRetryImage()) throw error;
        await new Promise(resolve => setTimeout(resolve, this.lastFrame ? 60 : 150));
      }
    }
    throw new RiderFault("http_503");
  }

  private canRetryImage() {
    return !this.armRequested || this.directSight || this.waitingBetweenMoves ||
      (!!this.gesture && performance.now() + 60 < this.expiresAt);
  }

  private async readFrame() {
    check(this.opening && !this.ended, "closed");
    try {
      const until = performance.now() + 5000;
      let skipped = 0;
      while (true) {
        const frame = await this.fetchFrame(until);
        const now = performance.now();
        if (now < frame.expiresAt && frame.sequence > skipped) {
          check(!this.ended && (!this.gesture || now < this.motionImageDeadline), "stale_frame");
          this.origin = frame.origin;
          this.lastFrame = frame.sequence;
          this.expiresAt = frame.expiresAt;
          return frame;
        }
        // A late JPEG never advances freshness or changes the pinned source.
        check(!this.ended && this.canRetryImage() &&
          (now + 60 < until || (this.directSight && this.lastFrame)) &&
          frame.sequence >= skipped, "stale_frame");
        this.origin = frame.origin;
        skipped = frame.sequence;
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    } catch (error) {
      this.recordFailure(error);
      await this.stop();
      throw error;
    }
  }

  private async decodeFrame(start: number, response: Response) {
    const header = (name: string) => response.headers.get("X-Rider-" + name) ?? "";
    const id = header("Frame-Id"), camera = header("Camera-Session");
    const sequence = Number(header("Sequence"));
    const epoch = header("Transport-Epoch"), revision = header("Pipeline-Revision");
    const origin = JSON.stringify([camera, epoch, revision]);
    const age = Number(header("Frame-Age-Ms"));
    check(!this.ended && header("Source") === "pi-camera" &&
      ["true", "false"].includes(header("Stale")) && header("Placeholder") === "false" &&
      ["capture", "pi-status-anchor-plus-host-elapsed"].includes(header("Frame-Age-Source")) &&
      header("Frame-Age-Ms").trim() && Number.isFinite(age) && age >= 0 &&
      camera && positive(sequence) && id === camera + "-" + sequence &&
      /^\d+$/.test(epoch) && positive(Number(revision)) &&
      (!this.origin || this.origin === origin) && sequence >= this.lastFrame, "stale_frame");
    // Validate the source before reading the body. A connection can break
    // mid-JPEG even when the response headers have already arrived.
    const blob = await response.blob();
    check(!this.ended && blob.type === "image/jpeg", "stale_frame");
    if (!blob.size) throw new TypeError("empty camera image");
    // Charge the entire HTTP trip. Re-reading one JPEG cannot extend its lifetime.
    const deadline = header("Stale") === "true" ? -Infinity : start + frameLimit - age;
    const expiresAt = sequence === this.lastFrame ? Math.min(this.expiresAt, deadline) : deadline;
    return { blob, id, expiresAt, sequence, origin };
  }

  // A timer may only stop. New motion always requires a fresh XR input sample.
  private checkDeadlines = () => {
    this.watchdog = undefined;
    if (this.ended || !this.gesture) return;
    const deadline = Math.min(this.lastInput + inputLimit, this.motionImageDeadline, this.renewed + this.timeout);
    const now = performance.now();
    if (now < deadline) {
      this.watchdog = setTimeout(this.checkDeadlines, Math.ceil(deadline - now));
      return;
    }
    this.fault = now >= this.motionImageDeadline ? "stale_frame" : "stale_input";
    void this.stop().catch(() => { /* stop() records the missing confirmation. */ });
  };

  private clearGesture() {
    clearTimeout(this.watchdog);
    this.watchdog = undefined;
    this.gesture = this.confirmed = this.desired = undefined;
    this.renewed = this.lastInput = -Infinity;
  }

  async drive(vx: number, yaw: number) {
    if (vx === 0 && yaw === 0) return this.release();
    check(this.armed, "closed");
    const now = performance.now();
    if (![vx, yaw].every(v => Number.isFinite(v) && Math.abs(v) <= 1) ||
      now >= this.motionImageDeadline || (this.gesture && (
        now - this.renewed >= this.timeout || now - this.lastInput >= inputLimit))) {
      this.fault = now >= this.motionImageDeadline ? "stale_frame" : "stale_input";
      await this.stop();
      throw new RiderFault(this.fault);
    }
    this.lastInput = now;
    this.desired = vx ? (vx > 0 ? "forward" : "backward") : yaw > 0 ? "right" : "left";
    if (this.pending || now - this.renewed < this.renewal) return;
    if (this.gesture?.direction !== this.desired) this.confirmed = undefined;
    this.gesture = {
      action: "move", device_settings: true, direction: this.desired,
      ...(!vx && { turn_mode: "in_place" }),
    };
    this.renewed = now;
    if (this.watchdog === undefined) this.checkDeadlines();
    if (!this.armed) return;
    await this.send({ ...this.gesture, mode: "hold", analog: { vx: vx * scale, yaw: yaw * scale } });
  }

  private async send(intent: Fields) {
    this.pending++;
    try {
      await this.command(intent);
    } catch (error) {
      // A brake can overtake its in-flight hold. Keep the session only if
      // the very next command was our release and Pi confirms it. Never replay.
      if (error instanceof StaleHold && this.releasing?.seq === error.seq + 1) {
        return await this.releasing.done;
      }
      this.recordFailure(error);
      await this.stop();
      throw error;
    } finally {
      this.pending--;
    }
  }

  async release() {
    if (!this.gesture || this.ended) return;
    const gesture = this.gesture;
    this.clearGesture();
    const done = this.send({ ...gesture, mode: "release" });
    this.releasing = { seq: this.seq, done };
    await done;
  }

  async stop() {
    this.ended = true;
    this.clearGesture();
    if (this.armSent) this.stopping ??= this.command({ action: "stop" }).catch(error => {
      this.fault = "stop_unconfirmed";
      throw error;
    });
    await this.stopping;
  }

  async close() {
    this.closing ??= this.dispose();
    await this.closing;
  }

  private async dispose() {
    try {
      // Do not wait for a camera read or an outstanding command before STOP.
      await this.stop();
    } finally {
      await this.opening?.catch(() => undefined);
      if (this.cameraOwned) {
        await this.reading;
        await this.json("/goal/s2_camera_preview", { enabled: false }).catch(error => {
          this.fault ||= "camera_cleanup";
          throw error;
        });
      }
    }
  }
}
