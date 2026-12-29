# Local XR scene export

The XR module can validate an SDK-neutral scene snapshot and produce the Vision
spatial-map v1 document. The scene producer supplies vertices in its declared
local frame, such as a Unity Scene/MRUK or OpenXR-based exporter. At this stage
the conversion and synthetic fixtures work offline. The Quest Browser also
has a direct WebXR producer described below. Physical headset qualification
remains outstanding.

## Quest Browser capture

The XR panel (including the Quest library launcher at `/xr?quest=1`) now offers
**Mapa przestrzenna** from its idle state. It opens a separate WebXR AR
session without robot control or the Raw Camera Access feature.

1. Complete Quest Space Setup (Settings → Boundary → Mixed Reality) and open
   the Venom panel in Quest Browser over HTTPS.
2. Select the spatial map panel and **Rozpocznij pozyskiwanie**. The browser
   requests access to spatial setup data through required WebXR
   `plane-detection`; `mesh-detection` is optional and checked at runtime.
3. With the headset on, wait for the AR prompt and use the controller trigger
   to read the current scene. If no planes or meshes are available, complete
   Space Setup in the system settings and retry. The session reports empty,
   unsupported, denied, tracking loss or invalid/oversized geometry separately.
4. After the capture confirms the number of layers, press the trigger again
   to finish. System exit, visibility loss or a reference-space reset before
   finishing discards the capture.
5. Download the map JSON and the separate headset pose JSON. Select the
   current capture session in the Vision panel, choose source Quest and import
   the map JSON; retain the pose file for calibration and qualification.

The runtime supplies plane polygon points or mesh vertices/indices, along
with object-space poses. The exporter transforms every vertex with those
poses into the same WebXR `local` reference space and retains optional
semantic labels. It exports a fresh map and origin ID per session because a
new WebXR session does not establish a common spatial reference with a prior
session. Object IDs are scoped to this snapshot. Coordinates remain metres,
right/up/back, right-handed. The pose timestamp comes from the same
`XRFrame` animation callback's monotonic clock. The scene's scan time is
unknown, so its `captured_ms` remains null. Map creation time is epoch ms.
Both documents have `pending` qualification. The browser imposes whole
snapshot limits of 512 layers, 250,000 vertices and 500,000 triangles, and
reserves room for normalized JSON overhead under the Vision 32 MiB limit.

The download builds the M01 neutral map and matching pose record directly;
the Python adapter below is useful for independent native producer files.
There is no background capture, map upload, camera streaming, registration
to a home frame or camera pose inference in the browser producer.

Sources: [Meta Quest Browser Mixed Reality support](https://developers.meta.com/vr/documentation/web/webxr-mixed-reality/),
[Meta scene understanding](https://developers.meta.com/vr/documentation/iwsdk/guides/11-scene-understanding/),
[WebXR Plane Detection](https://immersive-web.github.io/plane-detection/).

Offline checks cover the actual frame adapter and an IWER-assisted
browser scenario with fixture scene, controller events, JSON downloads and
cancellation. The browser's feature/permission grant, geometry quality,
scale, orientation and repeatability still require a physical Quest check.
The current Java launcher/Camera2 application has no native Scene SDK.

## Producer document

Use one JSON document for an exported scene revision. The synthetic
[fixture](../tests/fixtures/quest_scene_v1.json) shows every supported geometry
kind and optional pose samples. Its OpenXR pose samples have already been
expressed by the synthetic producer in the left-handed scene frame
`scene-origin-1`. The source API identifies the origin of the tracking evidence.
The adapter assumes producer-transformed coordinates in that declared frame.

| Field | Meaning |
| --- | --- |
| `schema_version` | Integer 1 |
| `map_id`, `revision`, `previous_revision` | Stable local scene identity, new revision, predecessor or null |
| `created_ms`, `captured_ms` | Unix epoch milliseconds of export creation and original scan when available; optional capture time may be null |
| `producer`, `producer_version` | Exporter identity and optional version |
| `session_id` | Scene capture/export session |
| `frame` | Tracking-origin ID, `unit: "m"`, handedness and ordered positive axis directions |
| `layers` | One or more polygon, mesh or point cloud records, described below |
| `pose_samples` | Optional local pose evidence with its own session and capture clock |

IDs consist of 1–128 ASCII letters/digits, with `_.:-` also allowed after the
first character. Preserve source anchor and layer identifiers across exports
when they stay valid. A different tracking origin requires a distinct frame ID.
The adapter accepts metre-valued source geometry in either declared
handedness. For example Unity reports a left-handed `right/up/forward` frame,
and OpenXR a right-handed `right/up/back` frame. Each declared positive axis
must be one of right, left, up, down, forward or back, and the axes must span
three independent directions with matching handedness.

Each layer contains:

- `layer_id`, an optional `anchor_id`, and an optional `semantic` label
  (e.g. floor, door, table).
- `kind: "polygon"` and at least three ordered, non-repeated `vertices` for
  planar boundaries. Vertices are x, y, z metre coordinates; do not repeat the
  first point at the end.
- `kind: "mesh"`, `vertices`, and `triangles` consisting of three distinct
  zero-based vertex indices per face. Volumetric scene surfaces may be exported
  as a mesh.
- `kind: "pointcloud"` or `"points"` and one or more measured `vertices` for
  point data.

Flatten each anchor's local geometry to the stated scene frame using the
producer's actual transform before export. The adapter rejects malformed
dimensions, coordinates, triangle indices, duplicate layer IDs, and
inconsistent references. It preserves geometry, scene axes, units, anchor
identifiers and semantics in the resulting map. All layers and the map are
marked `pending` until separate physical calibration/validation; there is
no implicit conversion to the home's global frame.

## Local conversion

Run from the XR repository with the installed module and Python environment.

```bash
python -m venom_module_xr.spatial_scene tests/fixtures/quest_scene_v1.json
python -m venom_module_xr.spatial_scene tests/fixtures/quest_scene_v1.json --poses
```

Replace the fixture with the local producer document when one is available. The
CLI emits JSON to stdout and errors to stderr with exit status 2. Redirect
stdout to a local destination using the normal tools for that machine; the
adapter does not persist or upload the scene. The limits are 32 MiB for input
and emitted JSON, 512 layers, 250,000 vertices and 500,000 triangles per layer.
Raw user-provided JSON is excluded from validation-error diagnostics.

The primary export uses the shared M01 neutral map envelope and a `quest`
source revision. Optional scene provenance and anchor identifiers are retained
in source/layer metadata. Its map, source and layer frame identifiers remain
local until Vision registers them in a shared calibrated frame.

## Pose records

The optional pose output is an independent v1 evidence document referencing
the same map and source frame. Its `status` is also `pending`. Each sample
specifies:

- `pose_kind` (headset or camera), `sensor_id`, `source_api` (openxr, webxr or
  meta-passthrough-camera), and the actual pose session ID.
- `frame_id`, matching the scene's tracking origin, `clock_id` and
  `captured_ms` in that clock's milliseconds. A `capture_sequence` may
  reference an image sequence when the producer has one.
- `tracking_state` (tracked, limited or lost); tracked requires both
  `position` and unit `rotation_xyzw` in the declared scene frame. A lost
  sample has no coordinates; limited tracking may omit coordinates.

The current native Camera2 stream carries factory lens poses relative to the
gyroscope and stereo frame timestamps. These are calibration inputs for
stereo, and the scene adapter does not accept them as world poses. WebXR's
existing headset-camera preview obtains a viewer pose in a local reference
space for rendering, but does not publish calibrated camera pose plus
synchronized exposure. A recorded pose sample therefore remains evidence
requiring qualification even when its source API reports tracking.

## Device qualification

Scene export from real Quest hardware (M03 A) and validation of synchronized
camera pose (M03 B) have no physical result from the synthetic adapter tests.
Before using actual room points or pose records:

1. Verify the WebXR spatial-data permission on Quest Browser and record the
   headset/OS/browser versions, available plane and mesh features, and room setup.
2. Produce an explicitly initiated local export of a single room. Check
   metre-scale dimensions, independent points and axis orientation. Record
   the source identity and frame/revision when repeating a scan.
3. For camera pose, verify the camera-to-head transform, image exposure and
   tracking clocks, and return-to-marked-point repeatability. Handle
   relocalization and tracking-origin changes as new frame evidence.
4. Send qualified scene geometry and synchronized observations through the
   respective Vision imports once the corresponding contracts are available.

XR's existing Camera2, WebXR camera and robot transports use their existing
paths. Scene capture is an independent, explicitly initiated WebXR session.

## Scene preview and operator controls

The immersive spatial mode overlays system plane outlines and mesh wireframes in the session-local space, refreshed at most twice per second before capture. The green heading denotes the tracked headset orientation, while the yellow ray originates from the tracked controller. The HUD reports available plane/mesh counts and distinct horizontal directions visited. Directions only describe headset orientation; room coverage remains unknown. Geometry from an unsuccessful refresh remains visibly dimmed.

- First trigger captures a snapshot. Subsequent grip actions select actual intersections of a tracked controller ray with the captured surfaces; B undoes the last point. The separate annotations JSON identifies the snapshot map, revision, frame and observation clock. A pauses or resumes; left X toggles semantic labels. Trigger again to finish.
- With empty scene data, grip twice to explicitly request system Space Setup, when the runtime exposes that API. After success the app rereads the scene and clears previous preview coverage. Otherwise use Quest settings. A reference-space reset or unexpected session exit cancels the recording.
- Quest closed polygons are normalized only when the last source-space vertex exactly matches the first. Duplicate interior points and degenerate geometry are rejected.

The IWER fixture verifies the browser capture and room-setup interaction with synthetic geometry. Real Quest performance, controller layout and room-capture permission behavior require hardware acceptance.

## Direct Vision session transfer

In Vision, open a scan session with a Quest geometry contribution and issue its scoped transfer token. Open the XR page on a secure Venom origin, with the session ID in the optional query parameter (for example `/xr?quest=1&session=example-session`), then paste the token. The token must never be embedded in the link. Pairing checks that the session is open. The token is held only in the current page; local export also works without pairing.

The second explicit trigger finishes the XR capture and sends the exact MapDocument bytes to the paired Vision session. During capture, bounded progress includes the latest local WebXR headset pose, identified by its session-specific frame, monotonic clock and tracking state. Limited/untracked poses omit coordinates. Geometry and headset coordinates remain pending and source-local. The upload uses ordered chunks of at most 1 MiB, SHA-256 per chunk and a final exact-byte SHA-256 commit. Interrupted uploads replay the chunks by hash from the same captured bytes. A successful readback shows the staged pending map in Vision; the operator still finishes the scan in Vision. A new token can recover an expired connection.

Map, pose and annotation downloads remain available. The v1 scan protocol has one committable artifact per source, so the exact map is the Quest transfer artifact, the latest pose is sent as typed progress, and full pose/annotation sidecars remain local files for future evidence ingestion.

The native relay limits the scanner to its four transport routes with Quest source and session ID validation, scoped Bearer authorization and a same-origin request. Existing robot and live Vision routes retain their policies. A physical headset end-to-end transfer is still required for A4 acceptance.
