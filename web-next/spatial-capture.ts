// WebXR's local reference space is right-handed, metres, +X right, +Y up, +Z back.
const MAX_LAYERS = 512;
const MAX_VERTICES = 250_000;
const MAX_TRIANGLES = 500_000;
const MAX_BYTES = 32 * 1024 * 1024;

type Point = [number, number, number];
type Layer = {
  layer_id: string;
  kind: "polygon" | "mesh";
  vertices: Point[];
  triangles?: Point[];
  semantic?: string;
};

export type CaptureIssue = "unavailable" | "empty" | "tracking" | "invalid" | "limit";
export class CaptureError extends Error {
  readonly issue: CaptureIssue;
  constructor(issue: CaptureIssue) {
    super(issue);
    this.issue = issue;
  }
}

function point(x: number, y: number, z: number): Point {
  if (![x, y, z].every(value => Number.isFinite(value) && Math.abs(value) <= 1e9))
    throw new CaptureError("invalid");
  return [x, y, z];
}

function transform(matrix: Float32Array, x: number, y: number, z: number): Point {
  return point(
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  );
}

function objectMatrix(frame: XRFrame, object: XRSpace, reference: XRReferenceSpace) {
  const pose = frame.getPose(object, reference);
  if (!pose || pose.emulatedPosition) throw new CaptureError("tracking");
  const matrix = pose.transform.matrix;
  if (matrix.length !== 16 || !matrix.every(Number.isFinite) ||
      Math.abs(matrix[3]) > 1e-6 || Math.abs(matrix[7]) > 1e-6 ||
      Math.abs(matrix[11]) > 1e-6 || Math.abs(matrix[15] - 1) > 1e-6)
    throw new CaptureError("invalid");
  return matrix;
}

function semantic(label: string | null | undefined) {
  return typeof label === "string" && label.trim() && Array.from(label).length <= 128
    ? { semantic: label } : {};
}

function planarLayer(frame: XRFrame, reference: XRReferenceSpace, plane: XRPlane, index: number): Layer {
  const matrix = objectMatrix(frame, plane.planeSpace, reference);
  const vertices = Array.from(plane.polygon, p => transform(matrix, p.x, p.y, p.z));
  const distinct = new Set(vertices.map(vertex => vertex.join(",")));
  if (vertices.length < 3 || distinct.size !== vertices.length) throw new CaptureError("invalid");
  return { layer_id: "plane-" + index, kind: "polygon", vertices, ...semantic(plane.semanticLabel) };
}

function meshLayer(frame: XRFrame, reference: XRReferenceSpace, mesh: XRMesh, index: number): Layer {
  const matrix = objectMatrix(frame, mesh.meshSpace, reference);
  const { vertices: coordinates, indices } = mesh;
  if (coordinates.length < 9 || coordinates.length % 3 || !indices.length || indices.length % 3)
    throw new CaptureError("invalid");
  const vertices: Point[] = [];
  const triangles: Point[] = [];
  for (let i = 0; i < coordinates.length; i += 3)
    vertices.push(transform(matrix, coordinates[i], coordinates[i + 1], coordinates[i + 2]));
  for (let i = 0; i < indices.length; i += 3) {
    const triangle: Point = [indices[i], indices[i + 1], indices[i + 2]];
    if (new Set(triangle).size !== 3 ||
        triangle.some(value => !Number.isInteger(value) || value < 0 || value >= vertices.length))
      throw new CaptureError("invalid");
    triangles.push(triangle);
  }
  return { layer_id: "mesh-" + index, kind: "mesh", vertices, triangles, ...semantic(mesh.semanticLabel) };
}

function detectionSets(frame: XRFrame) {
  const features = frame.session?.enabledFeatures;
  // Do not access an optional capability that the runtime explicitly withheld.
  return {
    planes: !features || features.includes("plane-detection") ? frame.detectedPlanes : undefined,
    meshes: !features || features.includes("mesh-detection") ? frame.detectedMeshes : undefined,
  };
}

export function hasSceneDetection(frame: XRFrame) {
  const { planes, meshes } = detectionSets(frame);
  return Boolean(planes || meshes);
}

function sceneLayers(frame: XRFrame, reference: XRReferenceSpace) {
  const { planes, meshes } = detectionSets(frame);
  if (!planes && !meshes) throw new CaptureError("unavailable");
  if (!(planes?.size || meshes?.size)) throw new CaptureError("empty");
  if ((planes?.size ?? 0) + (meshes?.size ?? 0) > MAX_LAYERS) throw new CaptureError("limit");

  // Limit the whole snapshot before materializing DOM point arrays or mesh indices.
  // This is intentionally tighter than Vision's per-layer limit.
  let vertices = 0;
  let triangles = 0;
  for (const plane of planes ?? []) vertices += plane.polygon.length;
  for (const mesh of meshes ?? []) {
    vertices += mesh.vertices.length / 3;
    triangles += mesh.indices.length / 3;
  }
  if (vertices > MAX_VERTICES || triangles > MAX_TRIANGLES) throw new CaptureError("limit");
  return [
    ...Array.from(planes ?? [], (plane, index) => planarLayer(frame, reference, plane, index + 1)),
    ...Array.from(meshes ?? [], (mesh, index) => meshLayer(frame, reference, mesh, index + 1)),
  ];
}

function encode(value: object) {
  const json = JSON.stringify(value);
  // Reserve room for the catalog's normalized fields and integer-to-float representation.
  if (new TextEncoder().encode(json).byteLength > MAX_BYTES - 4 * 1024 * 1024)
    throw new CaptureError("limit");
  return json;
}

export type SceneCapture = { map: string; poses: string; mapId: string; layerCount: number; tracking: "limited" | "tracked" };

// Called only in the active XR animation frame after the operator's capture action.
// A new session gets a new identity because WebXR local spaces cannot be equated across sessions.
export function captureScene(
  frame: XRFrame,
  reference: XRReferenceSpace,
  frameTime: number,
  sessionId: string,
  createdMs: number,
): SceneCapture {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,80}$/.test(sessionId) ||
      !Number.isSafeInteger(createdMs) || createdMs < 0 ||
      !Number.isFinite(frameTime) || frameTime < 0 || frameTime > Number.MAX_SAFE_INTEGER)
    throw new CaptureError("invalid");

  const layers = sceneLayers(frame, reference);
  const viewer = frame.getViewerPose(reference);
  if (!viewer) throw new CaptureError("tracking");
  const { position, orientation } = viewer.transform;
  const rotation = [orientation.x, orientation.y, orientation.z, orientation.w];
  if (!rotation.every(Number.isFinite) || Math.abs(Math.hypot(...rotation) - 1) > 0.001)
    throw new CaptureError("invalid");

  const mapId = "quest-webxr-" + sessionId;
  const revision = "capture-1";
  const spatialFrame = { id: "local-" + sessionId, unit: "m", handedness: "right", axes: ["right", "up", "back"] };
  const shared = { schema_version: 1, map_id: mapId, frame: spatialFrame, status: "pending" };
  const tracking = viewer.emulatedPosition ? "limited" : "tracked";
  const map = {
    ...shared,
    revision,
    previous_revision: null,
    created_ms: createdMs,
    // WebXR exposes observations of the current scene; the system's original room-scan time is unknown.
    sources: [{
      source_id: "quest", revision, session_id: sessionId, captured_ms: null,
      metadata: { producer: "webxr-scene" },
    }],
    layers: layers.map(layer => ({
      ...layer, source_id: "quest", source_revision: revision, frame_id: spatialFrame.id, status: "pending",
    })),
  };
  const poses = {
    ...shared,
    map_revision: revision,
    source_id: "quest",
    samples: [{
      pose_kind: "headset", source_api: "webxr", sensor_id: "quest-headset",
      session_id: sessionId, frame_id: spatialFrame.id, clock_id: "webxr-frame-monotonic",
      captured_ms: frameTime, capture_sequence: 1, tracking_state: tracking,
      position: point(position.x, position.y, position.z), rotation_xyzw: rotation,
    }],
  };
  return { map: encode(map), poses: encode(poses), mapId, layerCount: layers.length, tracking };
}

// Inputs are deliberately separate from robot XR and Raw Camera Access.
// select only queues a snapshot or finish; geometry is read on a subsequent active animation frame.
export function captureControls() {
  let snapshot: SceneCapture | null = null;
  let queued = false;
  let finished = false;
  return {
    select() {
      if (snapshot) finished = true;
      else queued = true;
    },
    tick(read: () => SceneCapture) {
      if (finished || !queued) return undefined;
      queued = false;
      snapshot = read();
      return snapshot;
    },
    result() { return finished ? snapshot : null; },
    reset() { queued = false; snapshot = null; finished = false; },
  };
}

