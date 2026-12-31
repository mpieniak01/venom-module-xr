import type { SceneCapture } from "./spatial-capture";

const CHUNK_BYTES = 1024 * 1024;
const MAP_BYTES = 32 * CHUNK_BYTES;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const MAP_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const TOKEN = /^smx2_[A-Za-z0-9_-]{43}$/;
const ROOT = "/api/vision/v1/scans";
export type TransferIssue = "invalid" | "denied" | "conflict" | "closed" | "network" | "failed";
export class TransferError extends Error {
  readonly issue: TransferIssue;
  constructor(issue: TransferIssue) { super(issue); this.issue = issue; }
}

export type ProgressState = "ready" | "capturing" | "paused" | "unavailable" | "transferring" | "verifying" | "failed";
export type PoseProgress = {
  frame_id: string;
  monotonic_ms: number;
  clock_id: "webxr-frame-monotonic";
  captured_ms?: number;
  pose: {kind: "headset"; tracking: "tracked" | "lost" | "unknown"; position_m?: number[]; orientation?: number[]};
};
export type Progress = {status: ProgressState; accepted_count?: number; reason?: string} & Partial<PoseProgress>;

type TransferView = {
  session_id: string;
  source: "quest";
  session_status: "open" | "finalizing" | "finished" | "cancelled";
  status: string;
  progress: {seq: number} | null;
  transfer: {next_seq: number; received_bytes: number; committed_sha256: string | null; chunk_count: number | null; format: string | null};
  map: {map_id: string; revision: string; sha256?: string} | null;
};

export type MapReceipt = {
  sessionId: string;
  mapId: string;
  revision: string;
  status: "pending" | "published";
};

// A receipt after reconnect comes from Vision's committed transfer record.
// The upload path additionally verifies the digest against the local bytes.
export function mapReceipt(view: TransferView): MapReceipt {
  const {transfer, map} = view;
  if (!transfer.committed_sha256 || !/^[a-f0-9]{64}$/.test(transfer.committed_sha256) ||
      !Number.isInteger(transfer.chunk_count) || !Number.isInteger(transfer.received_bytes) || transfer.received_bytes <= 0 ||
      transfer.received_bytes > MAP_BYTES || transfer.chunk_count !== Math.ceil(transfer.received_bytes / CHUNK_BYTES) ||
      transfer.next_seq !== transfer.chunk_count || transfer.format !== "map" ||
      !map || typeof map.map_id !== "string" || typeof map.revision !== "string" ||
      !MAP_ID.test(map.map_id) || !MAP_ID.test(map.revision) ||
      view.session_status === "cancelled" || !["ready", "published"].includes(view.status))
    throw new TransferError("conflict");
  return {sessionId: view.session_id, mapId: map.map_id, revision: map.revision,
    status: view.status === "published" ? "published" : "pending"};
}

export function poseProgress(pose: XRViewerPose | null | undefined, frameId: string, time: number): PoseProgress {
  const basis = {frame_id: frameId, monotonic_ms: Math.round(time), clock_id: "webxr-frame-monotonic" as const};
  const lost = {kind: "headset" as const, tracking: "lost" as const};
  const unknown = {...lost, tracking: "unknown" as const};
  if (!pose) return {...basis, pose: lost};
  const {position, orientation} = pose.transform;
  const p = [position.x, position.y, position.z];
  const q = [orientation.x, orientation.y, orientation.z, orientation.w];
  if (pose.emulatedPosition || !p.every(value => Number.isFinite(value) && Math.abs(value) <= 10000) ||
      !q.every(Number.isFinite) || Math.abs(Math.hypot(...q) - 1) > 0.001)
    return {...basis, pose: unknown};
  return {...basis, pose: {kind:"headset", tracking:"tracked", position_m:p, orientation:q}};
}

export function captureProgress(capture: SceneCapture): Progress {
  const samples = JSON.parse(capture.poses).samples;
  const sample = samples[0];
  const pose = {emulatedPosition: sample.tracking_state !== "tracked", transform: {
    position: {x:sample.position[0], y:sample.position[1], z:sample.position[2]},
    orientation:{x:sample.rotation_xyzw[0], y:sample.rotation_xyzw[1], z:sample.rotation_xyzw[2], w:sample.rotation_xyzw[3]},
  }} as XRViewerPose;
  return {status:"transferring", accepted_count:capture.layerCount, ...poseProgress(pose,sample.frame_id,sample.captured_ms)};
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, value => value.toString(16).padStart(2, "0")).join("");
}

export class QuestScanTransfer {
  private operation: Promise<void> | null = null;
  private disposed = false;
  private readonly controller = new AbortController();
  readonly sessionId: string;
  private readonly token: string;
  private readonly request: typeof fetch;
  constructor(sessionId: string, token: string, request: typeof fetch = (...args) => fetch(...args)) {
    this.sessionId = sessionId;
    this.token = token;
    this.request = request;
    if (!ID.test(sessionId) || !TOKEN.test(token)) throw new TransferError("invalid");
  }
  dispose() {
    this.disposed = true;
    this.controller.abort();
  }
  private async call(action: string, method: "GET" | "POST", body?: BodyInit, contentType?: string, hash?: string, sequence?: number): Promise<TransferView> {
    if (this.disposed) throw new TransferError("closed");
    const headers: Record<string,string> = {Authorization:"Bearer " + this.token, Accept:"application/json"};
    if (contentType) headers["Content-Type"] = contentType;
    if (hash) headers["X-Chunk-SHA256"] = hash;
    const url = ROOT + "/" + this.sessionId + "/" + action + "?source=quest" + (sequence === undefined ? "" : "&seq=" + sequence);
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 20000);
    const abort = () => timeout.abort();
    this.controller.signal.addEventListener("abort", abort, {once:true});
    try {
      const response = await this.request(url,{method,headers,body,credentials:"same-origin",cache:"no-store",redirect:"error",signal:timeout.signal});
      if (response.status === 401 || response.status === 403 || response.status === 404) throw new TransferError("denied");
      if (response.status === 409) throw new TransferError("conflict");
      if (!response.ok) throw new TransferError("failed");
      const data = await response.json() as TransferView;
      if (data.session_id !== this.sessionId || data.source !== "quest" ||
          !data.transfer || !Number.isInteger(data.transfer.next_seq) || data.transfer.next_seq < 0 ||
          data.transfer.next_seq > 128 || !Number.isInteger(data.transfer.received_bytes) ||
          data.transfer.received_bytes < 0 || data.transfer.received_bytes > MAP_BYTES)
        throw new TransferError("conflict");
      return data;
    } catch (error) {
      if (error instanceof TransferError) throw error;
      throw new TransferError(this.disposed ? "closed" : "network");
    } finally {
      clearTimeout(timer);
      this.controller.signal.removeEventListener("abort",abort);
    }
  }
  private json(action: string, value: object) {
    return this.call(action,"POST",JSON.stringify(value),"application/json");
  }
  private read() { return this.call("transfer","GET"); }
  async pair() {
    const view = await this.read();
    if (view.session_status !== "open") {
      if (view.session_status === "cancelled" || !view.transfer.committed_sha256) throw new TransferError("closed");
      mapReceipt(view);
    }
    return view;
  }
  private async postProgress(view: TransferView, progress: Progress) {
    if (view.session_status !== "open") throw new TransferError("closed");
    if (view.transfer.committed_sha256) return;
    const seq = (view.progress?.seq ?? -1) + 1;
    if (!Number.isSafeInteger(seq) || seq < 0 || seq > 2147483647) throw new TransferError("conflict");
    const accepted = await this.json("progress",{...progress,seq});
    if (accepted.progress?.seq !== seq) throw new TransferError("conflict");
  }
  // At most one observation update in flight; XR animation never waits for the network.
  report(progress: Progress, onError?: (error: unknown) => void, onReady?: () => void) {
    if (this.operation || this.disposed) return;
    this.operation = this.read().then(view => this.postProgress(view,progress)).then(() => onReady?.()).catch(error => onError?.(error)).finally(() => { this.operation = null; });
  }
  async upload(capture: SceneCapture, onProgress: (sent: number,total: number) => void) {
    await this.operation;
    const bytes = new TextEncoder().encode(capture.map);
    if (!bytes.length || bytes.length > MAP_BYTES) throw new TransferError("invalid");
    const hash = await digest(bytes);
    const count = Math.ceil(bytes.length / CHUNK_BYTES);
    const before = await this.read();
    if (before.transfer.committed_sha256) {
      this.verify(before,hash,count,bytes.length);
      onProgress(bytes.length,bytes.length);
      return before;
    }
    if (before.session_status !== "open") throw new TransferError("closed");
    await this.postProgress(before,captureProgress(capture));
    // Replay from zero every time. The server verifies the hash of each already
    // staged chunk, preventing resume against a different local capture.
    for (let seq = 0; seq < count; seq++) {
      const part = bytes.slice(seq * CHUNK_BYTES,(seq + 1) * CHUNK_BYTES);
      const accepted = await this.call("chunks","POST",part,"application/octet-stream",await digest(part),seq);
      const sent = Math.min((seq + 1) * CHUNK_BYTES,bytes.length);
      if (accepted.transfer.next_seq < seq + 1 || accepted.transfer.received_bytes < sent ||
          accepted.transfer.received_bytes > bytes.length || accepted.transfer.committed_sha256)
        throw new TransferError("conflict");
      onProgress(sent,bytes.length);
    }
    const afterChunks = await this.read();
    if (afterChunks.transfer.next_seq !== count || afterChunks.transfer.received_bytes !== bytes.length)
      throw new TransferError("conflict");
    await this.postProgress(afterChunks,{...captureProgress(capture),status:"verifying"});
    this.verify(await this.json("commit",{chunk_count:count,sha256:hash,format:"map"}),hash,count,bytes.length);
    const confirmed = await this.read();
    this.verify(confirmed,hash,count,bytes.length);
    return confirmed;
  }
  private verify(view: TransferView, hash: string, count: number, bytes: number) {
    mapReceipt(view);
    if (view.transfer.committed_sha256 !== hash || view.transfer.chunk_count !== count ||
        view.transfer.received_bytes !== bytes)
      throw new TransferError("conflict");
  }
}



/** The PC operator authorizes this request; credentials stay in browser memory. */
export async function requestQuestPairing(signal: AbortSignal, onCode: (code: string) => void): Promise<{sessionId: string; token: string}> {
  const claim = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, "0")).join("");
  async function post(route: "request" | "poll", body: object) {
    let response: Response;
    try {
      response = await fetch(ROOT + "/quest-pairing/" + route, {
        method: "POST", cache: "no-store", credentials: "same-origin", redirect: "error",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      });
    } catch {
      throw new TransferError(signal.aborted ? "denied" : "network");
    }
    if (!response.ok) throw new TransferError(response.status === 403 ? "denied" : response.status >= 500 ? "network" : "failed");
    try { return await response.json(); }
    catch { throw new TransferError("invalid"); }
  }
  const registered = await post("request", {claim, device: "web"});
  if (typeof registered.request_id !== "string" || !/^[a-f0-9]{32}$/.test(registered.request_id)) throw new TransferError("invalid");
  onCode(registered.request_id.slice(0, 8).toUpperCase());
  const deadline = Date.now() + 5 * 60 * 1000;
  while (!signal.aborted && Date.now() < deadline) {
    let value;
    try {
      value = await post("poll", {request_id: registered.request_id, claim});
    } catch (error) {
      if (signal.aborted || !(error instanceof TransferError) || error.issue !== "network") throw error;
      await new Promise(resolve => setTimeout(resolve, 2000));
      continue;
    }
    if (value.status === "approved") {
      if (typeof value.session_id !== "string" || !ID.test(value.session_id) ||
          typeof value.token !== "string" || !TOKEN.test(value.token)) throw new TransferError("invalid");
      return {sessionId: value.session_id, token: value.token};
    }
    if (value.status !== "waiting") throw new TransferError("invalid");
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new TransferError("denied");
}
