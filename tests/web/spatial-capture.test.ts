import assert from "node:assert/strict";
import test from "node:test";
import { captureControls, captureScene, CaptureError, sceneDetectionCounts } from "../../web-next/spatial-capture.ts";

const space = {} as XRReferenceSpace;
const identity = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const transform = Float32Array.of(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1);
const planeSpace = {};
const meshSpace = {};
const plane = {
  planeSpace,
  polygon: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }],
  semanticLabel: "floor",
};
const mesh = {
  meshSpace,
  vertices: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0),
  indices: Uint32Array.of(0, 1, 2),
  semanticLabel: "wall",
};
const viewer = {
  emulatedPosition: false,
  transform: { position: { x: 1, y: 2, z: 3 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
};

function frame(overrides: object = {}): XRFrame {
  return {
    detectedPlanes: new Set([plane]),
    detectedMeshes: new Set([mesh]),
    getPose: (object: unknown, reference: unknown) => {
      assert.equal(reference, space);
      return { transform: { matrix: object === planeSpace ? transform : identity }, emulatedPosition: false };
    },
    getViewerPose: (reference: unknown) => {
      assert.equal(reference, space);
      return viewer;
    },
    ...overrides,
  } as unknown as XRFrame;
}

function read(snapshot: XRFrame) {
  return captureScene(snapshot, space, 123.5, "session-1", 1730000000000);
}

test("scene layers use actual poses in the same local reference space", () => {
  const snapshot = read(frame());
  const map = JSON.parse(snapshot.map);
  const poses = JSON.parse(snapshot.poses);
  assert.deepEqual(map.frame, { id: "local-session-1", unit: "m", handedness: "right", axes: ["right", "up", "back"] });
  assert.equal(map.status, "pending");
  assert.equal(map.sources[0].source_id, "quest");
  assert.equal(map.sources[0].captured_ms, null);
  assert.equal(map.previous_revision, null);
  assert.deepEqual(map.layers.map((layer: any) => layer.vertices), [
    [[10, 20, 30], [10, 21, 30], [10, 20, 31]], [[0, 0, 0], [1, 0, 0], [1, 1, 0]],
  ]);
  assert.deepEqual(map.layers[1].triangles, [[0, 1, 2]]);
  assert.equal(map.layers[0].semantic, "floor");
  assert.equal(poses.map_id, map.map_id);
  assert.equal(poses.map_revision, map.revision);
  assert.deepEqual(poses.frame, map.frame);
  assert.deepEqual(poses.samples[0], {
    pose_kind: "headset", source_api: "webxr", sensor_id: "quest-headset",
    session_id: "session-1", frame_id: "local-session-1", clock_id: "webxr-frame-monotonic",
    captured_ms: 123.5, capture_sequence: 1, tracking_state: "tracked",
    position: [1, 2, 3], rotation_xyzw: [0, 0, 0, 1],
  });
  assert.equal(snapshot.layerCount, 2);
});

test("plane only and optional mesh-only observations are retained without invented layers", () => {
  assert.equal(read(frame({ detectedMeshes: undefined })).layerCount, 1);
  assert.equal(JSON.parse(read(frame({ detectedPlanes: undefined })).map).layers[0].kind, "mesh");
  assert.equal(read(frame({ getViewerPose: () => ({ ...viewer, emulatedPosition: true }) })).tracking, "limited");
});

const errorCode = (issue: string) => (error: unknown) => error instanceof CaptureError && error.issue === issue;

test("an explicitly withheld optional mesh capability cannot block a plane snapshot", () => {
  const snapshot = frame({ session: { enabledFeatures: ["local", "plane-detection"] } });
  Object.defineProperty(snapshot, "detectedMeshes", { get() { throw Error("not granted"); } });
  assert.deepEqual(sceneDetectionCounts(snapshot), { planes: 1, meshes: null });
  assert.equal(read(snapshot).layerCount, 1);
});

test("missing and empty scene APIs do not create map data", () => {
  assert.deepEqual(sceneDetectionCounts(frame({ detectedPlanes: undefined, detectedMeshes: undefined })), { planes: null, meshes: null });
  assert.deepEqual(sceneDetectionCounts(frame({ detectedPlanes: new Set(), detectedMeshes: new Set() })), { planes: 0, meshes: 0 });
  assert.throws(() => read(frame({ detectedPlanes: undefined, detectedMeshes: undefined })), errorCode("unavailable"));
  assert.throws(() => read(frame({ detectedPlanes: new Set(), detectedMeshes: new Set() })), errorCode("empty"));
});

test("lost, simulated, malformed and oversized geometry fails atomically", () => {
  assert.throws(() => read(frame({ getPose: () => null })), errorCode("tracking"));
  assert.throws(() => read(frame({ getPose: () => ({ emulatedPosition: true }) })), errorCode("tracking"));
  assert.throws(() => read(frame({ getViewerPose: () => null })), errorCode("tracking"));
  assert.throws(() => read(frame({ detectedPlanes: new Set([{ ...plane, polygon: [plane.polygon[0], ...plane.polygon] }]) })), errorCode("invalid"));
  assert.throws(() => read(frame({ detectedMeshes: new Set([{ ...mesh, indices: Uint32Array.of(0, 1, 3) }]) })), errorCode("invalid"));
  assert.throws(() => read(frame({ detectedMeshes: new Set([{ ...mesh, vertices: Float32Array.of(NaN, 0, 0, 1, 0, 0, 1, 1, 0) }]) })), errorCode("invalid"));
  assert.throws(() => read(frame({ detectedMeshes: new Set([{ ...mesh, vertices: new Float32Array(250001 * 3) }]) })), errorCode("limit"));
});

test("select queues one real frame and a second explicit select finishes", () => {
  const controls = captureControls();
  const actual = read(frame());
  const fail = () => { throw Error("must not capture without select"); };
  assert.equal(controls.tick(fail), undefined);
  assert.equal(controls.result(), null);
  controls.select();
  assert.throws(() => controls.tick(() => { throw new CaptureError("empty"); }), errorCode("empty"));
  assert.equal(controls.tick(fail), undefined);
  controls.select();
  controls.select();
  assert.equal(controls.tick(() => actual), actual);
  assert.equal(controls.result(), null);
  controls.select();
  assert.equal(controls.tick(fail), undefined);
  assert.equal(controls.result(), actual);
  controls.reset();
  assert.equal(controls.result(), null);
  controls.select();
  controls.tick(() => actual);
  controls.reset();
  assert.equal(controls.result(), null);
});

test("Quest closed rings drop exactly one matching endpoint in source space", () => {
  const polygon = [...plane.polygon.slice(0, 2), { x: 1, y: 0, z: 1 }, plane.polygon[2]];
  const withPolygon = (points: typeof polygon) => read(frame({ detectedPlanes: new Set([{ ...plane, polygon: points }]) }));
  assert.deepEqual(withPolygon([...polygon, polygon[0]]), withPolygon(polygon));
  assert.equal(JSON.parse(withPolygon(polygon).map).layers[0].vertices.length, 4);
  assert.throws(() => withPolygon([...polygon, polygon[0], polygon[0]]), errorCode("invalid"));
  assert.throws(() => withPolygon([polygon[0], polygon[1], polygon[0], ...polygon.slice(2)]), errorCode("invalid"));
  assert.throws(() => withPolygon([{x:0,y:0,z:0},{x:1,y:0,z:0},{x:2,y:0,z:0}]), errorCode("invalid"));
  assert.equal(JSON.parse(withPolygon([...polygon, { x: 0, y: 0, z: 0.00001 }]).map).layers[0].vertices.length, 5);
});

test("malformed reference transforms and viewer poses have a distinct status", () => {
  const reflection = Float32Array.from(identity);
  reflection[0] = -1;
  assert.throws(() => read(frame({ getPose: () => ({ transform: { matrix: reflection } }) })), errorCode("pose"));
  const nonfinite = Float32Array.from(identity);
  nonfinite[12] = NaN;
  assert.throws(() => read(frame({ getPose: () => ({ transform: { matrix: nonfinite } }) })), errorCode("pose"));
  const scale = Float32Array.from(identity);
  scale[0] = 2;
  assert.throws(() => read(frame({ getPose: () => ({ transform: { matrix: scale } }) })), errorCode("pose"));
  assert.throws(() => read(frame({ getViewerPose: () => ({ ...viewer, transform: { ...viewer.transform, orientation: {x: 0,y: 0,z: 0,w: 2} } }) })), errorCode("pose"));
});


test("out of range transformation is a pose problem while malformed source vertices stay invalid", () => {
  const far = Float32Array.from(identity);
  far[12] = 2e9;
  const farPose = () => ({ transform: { matrix: far } });
  assert.throws(() => read(frame({ getPose: farPose })), errorCode("pose"));
  const nearby = Float32Array.from(identity);
  nearby[12] = 0.9e9;
  const nearbyPose = () => ({ transform: { matrix: nearby } });
  const shiftedMesh = { ...mesh, vertices: Float32Array.of(0, 0, 0, 0.5e9, 0, 0, 0, 1, 0) };
  assert.throws(() => read(frame({ getPose: nearbyPose, detectedMeshes: new Set([shiftedMesh]) })), errorCode("pose"));
  const invalidMesh = { ...mesh, vertices: Float32Array.of(0, 0, 0, -2e9, 0, 0, 0, 1, 0) };
  assert.throws(() => read(frame({ getPose: nearbyPose, detectedMeshes: new Set([invalidMesh]) })), errorCode("invalid"));
});
