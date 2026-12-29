"""Adapt an explicit local XR scene export to Vision's neutral map contract.

The producer supplies geometry already expressed in one scene frame. This
adapter neither obtains an SDK scene nor calibrates its frame into the home.
"""

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, ValidationError, model_validator

MAX_DOCUMENT_BYTES = 32 * 1024 * 1024
MAX_LAYERS = 512
MAX_VERTICES = 250_000
MAX_TRIANGLES = 500_000

Identifier = Annotated[str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$")]
Label = Annotated[str, Field(min_length=1, max_length=128, pattern=r"\S")]
Coordinate = Annotated[FiniteFloat, Field(ge=-1_000_000_000, le=1_000_000_000)]
Vector3 = Annotated[list[Coordinate], Field(min_length=3, max_length=3)]
Quaternion = Annotated[list[FiniteFloat], Field(min_length=4, max_length=4)]
Timestamp = Annotated[int, Field(ge=0, le=2**53 - 1)]
Triangle = Annotated[list[Annotated[int, Field(ge=0)]], Field(min_length=3, max_length=3)]
Axis = Literal["right", "left", "up", "down", "forward", "back"]

# OpenXR uses right/up/back; Unity uses right/up/forward. Other permutations
# and sign flips are accepted when consistent with the declared handedness.
_AXIS = {
    "right": (0, 1),
    "left": (0, -1),
    "up": (1, 1),
    "down": (1, -1),
    "back": (2, 1),
    "forward": (2, -1),
}


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class SceneFrame(_StrictModel):
    id: Identifier
    unit: Literal["m"]
    handedness: Literal["left", "right"]
    axes: Annotated[list[Axis], Field(min_length=3, max_length=3)]

    @model_validator(mode="after")
    def check_axes(self):
        dimensions = [_AXIS[axis][0] for axis in self.axes]
        if len(set(dimensions)) != 3:
            raise ValueError("axes must span three different directions")
        inversions = sum(
            first > second
            for index, first in enumerate(dimensions)
            for second in dimensions[index + 1 :]
        )
        sign = (-1) ** inversions * math.prod(_AXIS[axis][1] for axis in self.axes)
        if self.handedness != ("right" if sign == 1 else "left"):
            raise ValueError("handedness does not agree with axes")
        return self


class SceneLayer(_StrictModel):
    layer_id: Identifier
    anchor_id: Identifier | None = None
    kind: Literal["polygon", "mesh", "pointcloud", "points"]
    vertices: Annotated[list[Vector3], Field(min_length=1, max_length=MAX_VERTICES)]
    triangles: Annotated[list[Triangle], Field(min_length=1, max_length=MAX_TRIANGLES)] | None = None
    semantic: Label | None = None

    @model_validator(mode="after")
    def check_geometry(self):
        if self.kind == "polygon":
            if len(self.vertices) < 3 or len({tuple(point) for point in self.vertices}) != len(self.vertices):
                raise ValueError("polygon must have at least three distinct vertices without a repeated closing point")
        if self.kind == "mesh":
            if self.triangles is None:
                raise ValueError("mesh requires triangles")
            for triangle in self.triangles:
                if len(set(triangle)) != 3 or max(triangle) >= len(self.vertices):
                    raise ValueError("triangle must reference three distinct existing vertices")
        elif self.triangles is not None:
            raise ValueError("only meshes may contain triangles")
        return self


class PoseSample(_StrictModel):
    """Unqualified XR tracking sample, separate from the static scene."""

    pose_kind: Literal["headset", "camera"]
    source_api: Literal["openxr", "webxr", "meta-passthrough-camera"]
    sensor_id: Identifier
    session_id: Identifier
    frame_id: Identifier
    clock_id: Identifier
    captured_ms: Annotated[FiniteFloat, Field(ge=0, le=2**53 - 1)]
    capture_sequence: Timestamp | None = None
    tracking_state: Literal["tracked", "limited", "lost"]
    position: Vector3 | None = None
    rotation_xyzw: Quaternion | None = None

    @model_validator(mode="after")
    def check_pose(self):
        has_pose = self.position is not None and self.rotation_xyzw is not None
        if (self.position is None) != (self.rotation_xyzw is None):
            raise ValueError("position and rotation must be supplied together")
        if self.tracking_state == "tracked" and not has_pose:
            raise ValueError("tracked sample requires a complete pose")
        if self.tracking_state == "lost" and has_pose:
            raise ValueError("lost tracking must not carry a pose")
        if self.rotation_xyzw is not None and not math.isclose(
            math.hypot(*self.rotation_xyzw), 1.0, rel_tol=0.001
        ):
            raise ValueError("rotation must be a unit quaternion in xyzw order")
        return self


class SceneExport(_StrictModel):
    schema_version: Annotated[int, Field(ge=1, le=1)]
    map_id: Identifier
    revision: Identifier
    previous_revision: Identifier | None = None
    created_ms: Timestamp
    captured_ms: Timestamp | None = None
    producer: Identifier
    producer_version: Label | None = None
    session_id: Identifier
    frame: SceneFrame
    layers: Annotated[list[SceneLayer], Field(min_length=1, max_length=MAX_LAYERS)]
    pose_samples: list[PoseSample] = Field(default_factory=list, max_length=100_000)

    @model_validator(mode="after")
    def check_references(self):
        if self.previous_revision == self.revision:
            raise ValueError("previous_revision must differ from revision")
        if self.captured_ms is not None and self.captured_ms > self.created_ms:
            raise ValueError("capture must not follow the creation of this export")
        if len({layer.layer_id for layer in self.layers}) != len(self.layers):
            raise ValueError("layer IDs must be unique")
        if any(sample.frame_id != self.frame.id for sample in self.pose_samples):
            raise ValueError("pose samples must use the exported scene frame")
        return self


def to_spatial_map(export: SceneExport) -> dict:
    """Emit the M01 v1 envelope using the producer's unchanged scene frame."""
    layers = []
    for layer in export.layers:
        geometry = layer.model_dump(exclude={"anchor_id"}, exclude_none=True)
        if layer.anchor_id is not None:
            geometry["metadata"] = {"anchor_id": layer.anchor_id}
        layers.append({
            **geometry,
            "source_id": "quest",
            "source_revision": export.revision,
            "frame_id": export.frame.id,
            "status": "pending",
        })

    metadata = {"producer": export.producer}
    if export.producer_version is not None:
        metadata["producer_version"] = export.producer_version
    if export.captured_ms is not None:
        metadata["captured_clock"] = "unix_epoch_ms"

    return {
        "schema_version": 1,
        "map_id": export.map_id,
        "revision": export.revision,
        "previous_revision": export.previous_revision,
        "created_ms": export.created_ms,
        "frame": export.frame.model_dump(),
        "status": "pending",
        "sources": [{
            "source_id": "quest",
            "revision": export.revision,
            "session_id": export.session_id,
            "captured_ms": export.captured_ms,
            "metadata": metadata,
        }],
        "layers": layers,
    }


def to_pose_records(export: SceneExport) -> dict:
    """Retain local pose evidence without qualifying it as a camera/world transform."""
    return {
        "schema_version": 1,
        "map_id": export.map_id,
        "map_revision": export.revision,
        "source_id": "quest",
        "frame": export.frame.model_dump(),
        "status": "pending",
        "samples": [
            sample.model_dump(exclude_none=True)
            for sample in export.pose_samples
        ],
    }


def _unique_json_fields(pairs: list[tuple[str, object]]) -> dict:
    record = {}
    for key, value in pairs:
        if key in record:
            raise ValueError("scene export contains duplicate JSON fields")
        record[key] = value
    return record


def read_scene_export(path: Path) -> SceneExport:
    with path.open("rb") as stream:
        raw = stream.read(MAX_DOCUMENT_BYTES + 1)
    if len(raw) > MAX_DOCUMENT_BYTES:
        raise ValueError("scene export exceeds the 32 MiB limit")
    data = json.loads(raw, object_pairs_hook=_unique_json_fields)
    return SceneExport.model_validate(data)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path, help="Local scene JSON exported by the XR producer")
    parser.add_argument("--poses", action="store_true", help="Output separate local XR pose records")
    args = parser.parse_args(argv)
    try:
        export = read_scene_export(args.scene)
        result = to_pose_records(export) if args.poses else to_spatial_map(export)
        encoded = json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        if len(encoded.encode("utf-8")) + 1 > MAX_DOCUMENT_BYTES:
            raise ValueError("converted export exceeds the 32 MiB limit")
    except ValidationError as error:
        # Keep raw private scene data out of diagnostics.
        for issue in error.errors(include_url=False, include_context=False, include_input=False)[:20]:
            # Extra-field locations include arbitrary names supplied by the file.
            unexpected = issue["type"] == "extra_forbidden"
            fields = (*issue["loc"][:-1], "<unexpected>") if unexpected else issue["loc"]
            location = ".".join(map(str, fields)) or "scene"
            message = "unexpected field" if unexpected else issue["msg"]
            print(f"{location}: {message}", file=sys.stderr)
        return 2
    except OSError:
        print("could not read local scene export", file=sys.stderr)
        return 2
    except (UnicodeError, RecursionError, json.JSONDecodeError):
        print("invalid scene JSON", file=sys.stderr)
        return 2
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 2
    print(encoded)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
