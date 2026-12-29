import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from venom_module_xr import spatial_scene

FIXTURE = Path(__file__).parent / "fixtures" / "quest_scene_v1.json"


@pytest.fixture
def scene_data():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def test_scene_map_preserves_coordinates_without_qualification(scene_data):
    export = spatial_scene.SceneExport.model_validate(scene_data)
    result = spatial_scene.to_spatial_map(export)

    assert result["schema_version"] == 1
    assert result["map_id"] == scene_data["map_id"]
    assert result["revision"] == "scan-1"
    assert result["previous_revision"] is None
    assert result["frame"] == scene_data["frame"]
    assert result["created_ms"] == scene_data["created_ms"]
    assert result["status"] == "pending"
    assert result["sources"] == [{
        "source_id": "quest",
        "revision": "scan-1",
        "session_id": "scene-demo",
        "captured_ms": 1700000000000,
        "metadata": {
            "producer": "unity-scene-fixture",
            "producer_version": "0.1",
            "captured_clock": "unix_epoch_ms",
        },
    }]
    assert "pose_samples" not in result
    for actual, expected in zip(result["layers"], scene_data["layers"], strict=True):
        assert actual["status"] == "pending"
        assert actual["source_id"] == "quest"
        assert actual["source_revision"] == result["revision"]
        assert actual["frame_id"] == result["frame"]["id"]
        assert actual["layer_id"] == expected["layer_id"]
        assert actual["kind"] == expected["kind"]
        assert actual["vertices"] == expected["vertices"]
        assert actual["semantic"] == expected["semantic"]
        assert actual.get("triangles") == expected.get("triangles")
        if "anchor_id" in expected:
            assert actual["metadata"] == {"anchor_id": expected["anchor_id"]}


def test_pose_output_is_separate_and_retains_tracking_state(scene_data):
    export = spatial_scene.SceneExport.model_validate(scene_data)
    result = spatial_scene.to_pose_records(export)

    assert result["map_id"] == "quest-demo-room"
    assert result["map_revision"] == "scan-1"
    assert result["frame"] == scene_data["frame"]
    assert result["status"] == "pending"
    assert result["samples"] == scene_data["pose_samples"]
    assert "layers" not in result
    assert "position" not in result["samples"][1]
    assert "rotation_xyzw" not in result["samples"][1]


def test_empty_pose_export_and_missing_capture_time(scene_data):
    scene_data.pop("pose_samples")
    scene_data.pop("captured_ms")
    export = spatial_scene.SceneExport.model_validate(scene_data)
    result = spatial_scene.to_spatial_map(export)

    assert result["sources"][0]["captured_ms"] is None
    assert "captured_clock" not in result["sources"][0]["metadata"]
    assert spatial_scene.to_pose_records(export)["samples"] == []


@pytest.mark.parametrize(
    ("axes", "handedness"),
    [
        (["right", "up", "back"], "right"),
        (["right", "up", "forward"], "left"),
        (["right", "forward", "up"], "right"),
        (["left", "up", "back"], "left"),
    ],
)
def test_supported_frame_axes(scene_data, axes, handedness):
    scene_data["frame"].update(axes=axes, handedness=handedness)
    export = spatial_scene.SceneExport.model_validate(scene_data)
    assert spatial_scene.to_spatial_map(export)["frame"] == scene_data["frame"]


def set_nested(scene_data, path, value):
    target = scene_data
    for item in path[:-1]:
        target = target[item]
    target[path[-1]] = value


@pytest.mark.parametrize(
    ("path", "value"),
    [
        (("schema_version",), 2),
        (("schema_version",), True),
        (("created_ms",), True),
        (("created_ms",), 2**53),
        (("captured_ms",), 1700000001001),
        (("previous_revision",), "scan-1"),
        (("map_id",), "../private"),
        (("session_id",), ""),
        (("frame", "unit"), "unknown"),
        (("frame", "axes"), ["right", "left", "forward"]),
        (("frame", "axes"), ["right", "up", "up"]),
        (("frame", "handedness"), "right"),
        (("layers",), []),
        (("layers", 1, "layer_id"), "floor-geometry"),
        (("layers", 0, "vertices"), [[0, 0, 0], [1, 0, 0]]),
        (("layers", 0, "vertices", 3), [0, 0, 0]),
        (("layers", 0, "vertices", 0, 0), float("inf")),
        (("layers", 0, "vertices", 0, 0), 1e10),
        (("layers", 0, "semantic"), " "),
        (("layers", 0, "vertices", 0, 0), True),
        (("layers", 0, "triangles"), [[0, 1, 2]]),
        (("layers", 1, "triangles"), None),
        (("layers", 1, "triangles"), [[0, 1, 4]]),
        (("layers", 1, "triangles"), [[0, 0, 2]]),
        (("layers", 1, "triangles"), [[-1, 1, 2]]),
        (("layers", 2, "vertices"), [[0, 1]]),
        (("pose_samples", 0, "frame_id"), "recentered-frame"),
        (("pose_samples", 0, "source_api"), "camera2"),
        (("pose_samples", 0, "position"), None),
        (("pose_samples", 0, "rotation_xyzw"), [0, 0, 0, 0]),
        (("pose_samples", 0, "clock_id"), ""),
        (("pose_samples", 0, "captured_ms"), -1),
        (("pose_samples", 0, "captured_ms"), 2**53),
        (("pose_samples", 0, "capture_sequence"), 2**53),
        (("pose_samples", 1, "tracking_state"), "tracked"),
        (("pose_samples", 1, "capture_sequence"), True),
    ],
)
def test_rejects_bad_reference_or_geometry(scene_data, path, value):
    set_nested(scene_data, path, value)
    with pytest.raises(ValidationError):
        spatial_scene.SceneExport.model_validate(scene_data)


def test_lost_pose_rejects_stale_coordinates(scene_data):
    old_pose = copy.deepcopy(scene_data["pose_samples"][0])
    old_pose["tracking_state"] = "lost"
    scene_data["pose_samples"][0] = old_pose
    with pytest.raises(ValidationError, match="lost tracking"):
        spatial_scene.SceneExport.model_validate(scene_data)


def test_producer_cannot_claim_qualification(scene_data):
    scene_data["layers"][0]["status"] = "validated"
    with pytest.raises(ValidationError):
        spatial_scene.SceneExport.model_validate(scene_data)


def test_cli_outputs_a_map_and_separate_poses(capsys):
    assert spatial_scene.main([str(FIXTURE)]) == 0
    map_result = json.loads(capsys.readouterr().out)
    assert len(map_result["layers"]) == 3
    assert "samples" not in map_result

    assert spatial_scene.main([str(FIXTURE), "--poses"]) == 0
    pose_result = json.loads(capsys.readouterr().out)
    assert len(pose_result["samples"]) == 2
    assert pose_result["status"] == "pending"


def test_cli_rejects_private_invalid_record_without_echo(tmp_path, capsys, scene_data):
    scene_data["map_id"] = "INVALID PRIVATE LABEL"
    path = tmp_path / "bad.json"
    path.write_text(json.dumps(scene_data), encoding="utf-8")

    assert spatial_scene.main([str(path)]) == 2
    output = capsys.readouterr()
    assert output.out == ""
    assert "map_id" in output.err
    assert "INVALID PRIVATE LABEL" not in output.err


def test_cli_rejects_oversized_input(monkeypatch, capsys):
    monkeypatch.setattr(spatial_scene, "MAX_DOCUMENT_BYTES", 1)
    assert spatial_scene.main([str(FIXTURE)]) == 2
    output = capsys.readouterr()
    assert not output.out
    assert "exceeds" in output.err


def test_cli_rejects_duplicate_fields(tmp_path, capsys):
    path = tmp_path / "duplicate.json"
    path.write_text('{"schema_version":1,"schema_version":2}', encoding="utf-8")
    assert spatial_scene.main([str(path)]) == 2
    output = capsys.readouterr()
    assert not output.out
    assert "duplicate JSON fields" in output.err


def test_followup_scene_preserves_revision_link(scene_data):
    scene_data["revision"] = "scan-2"
    scene_data["previous_revision"] = "scan-1"
    scene_data["frame"]["id"] = "scene-origin-2"
    for sample in scene_data["pose_samples"]:
        sample["frame_id"] = "scene-origin-2"
    result = spatial_scene.to_spatial_map(spatial_scene.SceneExport.model_validate(scene_data))
    assert result["revision"] == "scan-2"
    assert result["previous_revision"] == "scan-1"
    assert result["frame"]["id"] == "scene-origin-2"
    assert all(layer["frame_id"] == "scene-origin-2" for layer in result["layers"])


def test_cli_redacts_extra_field_name(tmp_path, capsys, scene_data):
    scene_data["layers"][0]["private-room-name\nterminal-control"] = "private value"
    path = tmp_path / "invalid.json"
    path.write_text(json.dumps(scene_data), encoding="utf-8")
    assert spatial_scene.main([str(path)]) == 2
    output = capsys.readouterr()
    assert not output.out
    assert "layers.0.<unexpected>: unexpected field" in output.err
    assert "private" not in output.err
    assert "terminal-control" not in output.err


def test_cli_handles_missing_file_and_deep_json_without_private_path(tmp_path, capsys, monkeypatch):
    path = tmp_path / "private-room-export.json"
    assert spatial_scene.main([str(path)]) == 2
    assert "private-room" not in capsys.readouterr().err
    path.write_text("[" * 2000 + "0" + "]" * 2000, encoding="utf-8")
    assert spatial_scene.main([str(path)]) == 2
    assert not capsys.readouterr().out

    def recursion_limit(*args, **kwargs):
        raise RecursionError("private diagnostic")

    monkeypatch.setattr(spatial_scene.json, "loads", recursion_limit)
    assert spatial_scene.main([str(path)]) == 2
    output = capsys.readouterr()
    assert not output.out
    assert output.err.strip() == "invalid scene JSON"
