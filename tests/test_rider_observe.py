import io
import json
from types import SimpleNamespace

import httpx
import pytest

from scripts import rider_observe
from scripts.rider_observe import frame_key, matching_motion, shift


def test_reject_old_and_placeholder():
    h = {
        "x-rider-" + name: value
        for name, value in {
            "source": "pi-camera",
            "stale": "false",
            "placeholder": "false",
            "frame-age-source": "capture",
            "frame-age-ms": "20",
            "camera-session": "a",
            "transport-epoch": "1",
            "pipeline-revision": "2",
            "sequence": "7",
            "frame-id": "a-7",
        }.items()
    }
    h["content-type"] = "image/jpeg"
    assert frame_key(h, 50) == (("a", "1", "2"), 7)
    assert frame_key(h, 280) is None
    for name, val in [("placeholder", "true"), ("frame-id", "b-7"), ("stale", "true")]:
        assert frame_key({**h, "x-rider-" + name: val}, 50) is None


def test_operator_panel():
    ack = dict(
        action="move",
        source="manual",
        execution_context="panel",
        output={"lx": 1, "az": 0},
        accepted=True,
        status="executed",
        panel_id="abcde123-456",
    )
    assert matching_motion(ack, "abcde123")
    assert not matching_motion(dict(ack, output={"lx": 0, "az": 0}), "abcde123")
    assert not matching_motion(ack, "abcde124")
    assert not matching_motion(dict(ack, mode="release"), "abcde123")
    assert not matching_motion(dict(ack, accepted=False), "abcde123")
    for requested in ({"mode": "release"}, {"vx": 0, "yaw": 0}, {"vx": float("nan")}):
        assert not matching_motion(
            dict(ack, requested=requested, output={"lx": 0.033}), "abcde123"
        )
    for requested in ({"mode": "hold"}, {"vx": 0.2, "yaw": 0}, {"vx": 0, "yaw": -0.3}):
        assert matching_motion(dict(ack, requested=requested), "abcde123")


def test_image_motion():
    pytest.importorskip("cv2")
    import numpy as np

    img = np.random.default_rng(16).integers(0, 256, (240, 320), np.uint8)
    shifted = np.roll(img, 4, axis=1)
    assert shift(img, shifted) == pytest.approx(4, abs=0.1)
    patch = img.copy()
    patch[:60, :60] = shifted[:60, :60]
    assert shift(img, patch) < 0.1
    assert shift(img, img) < 0.1
    assert shift(img * 0, img * 0) is None


@pytest.mark.parametrize("usb", [True, False])
@pytest.mark.parametrize("recover", [True, False])
def test_gaps_do_not_reuse_stop(monkeypatch, capsys, usb, recover):
    pytest.importorskip("cv2")
    clock = 0.0

    def advance(seconds):
        nonlocal clock
        clock += seconds

    monkeypatch.setattr(
        rider_observe, "time", SimpleNamespace(monotonic=lambda: clock, sleep=advance)
    )
    stream = io.StringIO()
    row = dict(
        quest=True,
        riderAck={"panel": "abcde123", "arm": 1, "stop": 1, "error": ""},
        seq=1,
        frames=0,
        jointSamples=1,
        riderHolds=1,
        event="end",
    )
    if usb:
        row["usbKeys"] = True
    conn = {"session": "sid", "device_id": "rider-pi"}
    safety = dict(
        stale=False,
        simulated=False,
        state="DISARMED",
        moving=False,
        sdk_output={"stopped": True, "linear_step": 0, "turn_step": 0},
    )
    calls = 0

    def respond(request):
        nonlocal calls
        if request.url.path == "/config":
            return httpx.Response(200, json=dict(conn, device_guard_version=1))
        assert request.url.path == "/status"
        calls += 1
        if calls == 1:
            # Initial STOP before the headset reports the end cannot prove a final STOP.
            stream.write(json.dumps(row) + "\n")
            stream.seek(0)
        if calls == 3:
            raise httpx.ReadTimeout("gap")
        if calls == 4:
            return httpx.Response(503)
        ok = calls == 1 or (recover and calls > 4)
        control = {"data": {"safety": safety}} if ok else None
        return httpx.Response(200, json={"connection": conn, "control": control})

    with httpx.Client(
        base_url="http://test", transport=httpx.MockTransport(respond)
    ) as client:
        assert rider_observe.observe(client, lambda: map(json.loads, stream), 2) == 2
    report = json.loads(capsys.readouterr().out)
    assert report["statusGaps"] >= 3
    assert report["stopped"] is recover
    assert report["inputSource"] == ("usb-keyboard" if usb else "quest-touch")
    assert not report["touchCorrelated"]
    assert not report["correlated"]


def test_follow_first_session_and_skip_history(tmp_path):
    directory = tmp_path / "logs"
    poll = rider_observe.daily_log(directory)
    assert list(poll()) == []
    assert not directory.exists()
    directory.mkdir()
    now = rider_observe.datetime.now(rider_observe.timezone.utc)
    path = directory / (now.date().isoformat() + ".jsonl")
    path.write_bytes(b'{"seq":1}\n{"seq":')
    assert list(poll()) == [{"seq": 1}]
    with path.open("ab") as stream:
        stream.write(b"2}\n")
    assert list(poll()) == [{"seq": 2}]
    assert list(poll()) == []
    restart = rider_observe.daily_log(directory)
    assert list(restart()) == []
    with path.open("ab") as stream:
        stream.write(b'{"seq":3}\n')
    assert list(restart()) == [{"seq": 3}]
