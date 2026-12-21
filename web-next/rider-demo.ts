// The only unbound request is GET /config. X-Rider-Demo-Session requires a
// matching in-process simulator on the server, including on STOP and reads.
const base = "/api/v1/rider";
const frameLimit = 300;
type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields =>
  value && typeof value === "object" ? value as Fields : {};
const bodyOf = (value: unknown) => fields(fields(value).data ?? value);
function requireDemo(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new Error("rider_demo_" + reason);
}
function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** One explicit DemoPi activation. Closing or stopping requires a new instance.
 * The XR loop supplies current input; no timer or retry can replay an old hold.
 */
export class RiderDemoSession {
  private readonly transport: typeof fetch;
  private readonly panel = crypto.randomUUID();
  private session = "";
  private generation = "";
  private revision = 0;
  private seq = 0;
  private ttl = 500;
  private renewal = 0;
  private timeout = 0;
  private clock = 0;
  private cameraOwned = false;
  private armRequested = false;
  private armed = false;
  private ended = false;
  private opening?: Promise<void>;
  private stopping?: Promise<void>;
  private closing?: Promise<void>;
  private reading?: Promise<void>;
  private lastFrame = BigInt(0);
  private captured = -Infinity;
  private gesture?: Fields;
  private renewed = -Infinity;
  private pending = 0;
  accepted = 0;

  constructor(transport: typeof fetch = fetch) {
    // Native window.fetch must not be invoked with this session as receiver.
    this.transport = (...args) => transport(...args);
  }

  private async request(path: string, body?: Fields) {
    const headers = new Headers();
    if (path !== "/config") {
      requireDemo(this.session, "no_session");
      headers.set("X-Rider-Session", this.session);
      headers.set("X-Rider-Demo-Session", this.session);
    }
    if (body) headers.set("Content-Type", "application/json");
    const response = await this.transport(base + path, {
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      redirect: "error", cache: "no-store", headers,
      signal: AbortSignal.timeout(path === "/control" ? this.ttl : 2000),
    });
    requireDemo(response.ok, "http_" + response.status);
    return response;
  }

  private async json(path: string, body?: Fields) {
    const result = await (await this.request(path, body)).json();
    const data = bodyOf(result);
    requireDemo(result.ok !== false && data.ok !== false && !data.error, "rejected");
    return data;
  }

  async open() {
    requireDemo(!this.opening && !this.ended, "closed");
    this.opening = this.activate();
    try {
      await this.opening;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private async activate() {
    const config = await this.json("/config");
    requireDemo(!this.ended && config.demo_guard_version === 1 &&
      typeof config.session === "string" && config.session && config.device_id &&
      Array.isArray(config.devices) && config.devices.some(
        d => d.id === config.device_id && d.mode === "demo"), "not_selected");
    this.session = config.session;
    const start = performance.now();
    const status = await this.json("/status?section=control");
    const connection = fields(status.connection);
    requireDemo(!this.ended && connection.session === this.session &&
      connection.device_id === config.device_id && connection.mode === "demo" &&
      connection.configured === true && !fields(status.errors).control, "session_changed");
    const control = bodyOf(status.control), safety = fields(control.safety);
    const settings = bodyOf(status.settings), modes = fields(settings.control_modes);
    requireDemo(safety.state === "DISARMED" && safety.ready === true &&
      safety.stale === false && fields(safety.panel_control).version === 1 &&
      typeof safety.generation === "string" && safety.generation &&
      Number.isSafeInteger(safety.last_seq) && Number.isSafeInteger(settings.revision),
      "not_ready");
    requireDemo(modes.analog_hold_version === 1 && modes.in_place_turn_version === 1 &&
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
    requireDemo(typeof control.server_time === "number" &&
      Number.isFinite(control.server_time) && performance.now() - start < this.ttl, "clock");
    this.clock = control.server_time * 1000 - performance.now();
    const activity = fields(fields(bodyOf(status.telemetry).camera).activity);
    requireDemo(typeof activity.on === "boolean", "camera_unknown");
    if (!activity.on) {
      this.cameraOwned = true;
      await this.json("/goal/s2_camera_preview", { enabled: true });
    }
    requireDemo(!this.ended, "closed");
    this.armRequested = true;
    await this.command({
      action: "arm", owner: "manual", arming_mode: "operator",
      operator_consent: true, operator_plan: "XR DemoPi",
    });
    requireDemo(!this.ended, "closed");
    this.armed = true;
  }

  private async command(intent: Fields) {
    const request_id = crypto.randomUUID();
    const stop = intent.action === "stop";
    const response = await this.json("/control", {
      ...intent, request_id, source: "manual", execution_context: "panel",
      ...(!stop && {
        generation: this.generation, seq: ++this.seq, panel_id: this.panel,
        ts: (performance.now() + this.clock) / 1000, ttl_ms: this.ttl,
        settings_revision: this.revision,
      }),
    });
    const ack = fields(response.ack), safety = fields(response.safety);
    requireDemo(response.confirmed === true && response.pending !== true &&
      ack.request_id === request_id && ack.action === intent.action &&
      ack.accepted === true && ack.status === "executed" &&
      ack.physical_completion === "not_applicable", "unconfirmed");
    if (stop) {
      requireDemo(safety.state === "DISARMED", "stop_unconfirmed");
      return;
    }
    requireDemo(ack.command_generation === this.generation &&
      ack.generation === safety.generation && typeof safety.generation === "string" &&
      safety.generation && (intent.action === "arm" || safety.generation === this.generation) &&
      safety.state === "ARMED" && safety.owner === "manual" &&
      fields(safety.panel_control).holder === this.panel, "ownership");
    if (intent.mode === "hold") this.accepted++;
    this.generation = safety.generation;
  }

  frame() {
    const read = this.readFrame();
    this.reading = read.then(() => undefined, () => undefined);
    return read;
  }

  private async readFrame() {
    requireDemo(this.armed && !this.ended, "closed");
    try {
      const response = await this.request("/camera/raw");
      const id = response.headers.get("X-Rider-Frame-Id") ?? "";
      const at = Number(response.headers.get("X-Rider-Observed-At")) * 1000 - this.clock;
      const blob = await response.blob();
      const elapsed = performance.now() - at;
      requireDemo(!this.ended && response.headers.get("X-Rider-Source") === "demo" &&
        response.headers.get("X-Rider-Stale") === "false" &&
        /^\d{1,24}$/.test(id) && BigInt(id) > this.lastFrame &&
        blob.type === "image/png" && blob.size > 0 &&
        elapsed >= -this.ttl && elapsed < frameLimit, "stale_frame");
      this.lastFrame = BigInt(id);
      this.captured = Math.min(at, performance.now());
      return { blob, id, expiresAt: this.captured + frameLimit };
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async drive(vx: number, yaw: number) {
    if (vx === 0 && yaw === 0) return this.release();
    requireDemo(this.armed && !this.ended, "closed");
    const now = performance.now();
    if (![vx, yaw].every(v => Number.isFinite(v) && Math.abs(v) <= 1) ||
      now - this.captured >= frameLimit || (this.gesture && now - this.renewed >= this.timeout)) {
      await this.stop();
      throw new Error("rider_demo_stale_input");
    }
    if (this.pending || now - this.renewed < this.renewal) return;
    this.gesture = {
      action: "move", device_settings: true,
      direction: vx ? (vx > 0 ? "forward" : "backward") : yaw > 0 ? "right" : "left",
      ...(!vx && { turn_mode: "in_place" }),
    };
    this.renewed = now;
    await this.send({ ...this.gesture, mode: "hold", analog: { vx, yaw } });
  }

  private async send(intent: Fields) {
    this.pending++;
    try {
      await this.command(intent);
    } catch (error) {
      await this.stop();
      throw error;
    } finally {
      this.pending--;
    }
  }

  async release() {
    if (!this.gesture || this.ended) return;
    const gesture = this.gesture;
    this.gesture = undefined;
    this.renewed = -Infinity;
    await this.send({ ...gesture, mode: "release" });
  }

  async stop() {
    this.ended = true;
    this.gesture = undefined;
    if (this.armRequested) this.stopping ??= this.command({ action: "stop" });
    await this.stopping;
  }

  async close() {
    this.ended = true;
    this.closing ??= this.dispose();
    await this.closing;
  }

  private async dispose() {
    await this.opening?.catch(() => undefined);
    try {
      await this.stop();
    } finally {
      // STOP is urgent. Only closing our preview waits for the last raw request.
      if (this.cameraOwned) {
        await this.reading;
        await this.json("/goal/s2_camera_preview", { enabled: false });
      }
    }
  }
}
