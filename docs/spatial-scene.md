# Local XR scene export

The XR module can validate an SDK-neutral scene snapshot and produce the Vision
spatial-map v1 document. The scene producer supplies vertices in its declared
local frame, such as a Unity Scene/MRUK or OpenXR-based exporter. At this stage
the conversion and synthetic fixtures work offline. Obtaining the real room
scene on a headset requires a separate device integration.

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

1. Verify the supported scene/anchor API and spatial-data permissions for the
   installed headset OS, Unity/OpenXR SDK or relevant native stack.
2. Produce an explicitly initiated local export of a single room. Check
   metre-scale dimensions, independent points and axis orientation. Record
   the source identity and frame/revision when repeating a scan.
3. For camera pose, verify the camera-to-head transform, image exposure and
   tracking clocks, and return-to-marked-point repeatability. Handle
   relocalization and tracking-origin changes as new frame evidence.
4. Send qualified scene geometry and synchronized observations through the
   respective Vision imports once the corresponding contracts are available.

XR's existing Camera2, WebXR and robot transports are unaffected by the
offline adapter. It introduces no device connection or camera/robot command.
