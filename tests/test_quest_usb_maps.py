import hashlib
import json

import pytest

from scripts import quest_usb_watch as watch
from scripts import quest_usb_maps as usb
from scripts.quest_usb_watch import tracking_state

UID = "a" * 32
MAP = f"quest-{UID}.json"
MARK = f"quest-{UID}.ready"
CSV = "quest-hardware-" + "b" * 32 + ".csv"
POSE = b"100,1,7,1,0,1.5,0,0,0,0,1\n"
ROWS = (",".join(usb.HEADER) + "\n").encode() + POSE
LOC = dict(building="home", level="one", room="salon")


def test_lighting_requires_recent_device_evidence():
    dark = "100.500 928 121 W Tracking: Vega: Images too dark"
    rotation = "Tracking Level: 3DOF (PosTracked=0, PosValid=1) Valid: Yes"
    full = "Tracking Level: 6DOF (PosTracked=1, PosValid=1, OrientTracked=1, OrientValid=1)"
    scanner = "= Window Focus =\n  Process: pl.venom.xr.scan UID: 123"
    assert tracking_state(rotation, scanner, dark, 108) == "dark"
    still = "101.0 928 1632 W Tracking: VioInitialization: Skipping: Device is static."
    assert tracking_state(rotation, scanner, still, 105) == "static"
    assert tracking_state(rotation, scanner, still + "\n" + dark, 105) == "dark"
    assert tracking_state(rotation, scanner, still, 110) == "rotation"
    assert tracking_state(rotation, scanner, dark, 109) == "rotation"
    assert tracking_state(rotation, scanner, dark, 99) == "rotation"
    assert tracking_state(full, scanner, dark, 105) == "scanner"
    assert (
        tracking_state(full, "OculusLinkAvailableDialogActivity", "", 105)
        == "link_prompt"
    )
    assert tracking_state(full, "Process: pl.venom.xr.scan", "", 0) == "position"
    assert tracking_state(full + "\n" + rotation, scanner, "", 0) == "rotation"
    assert tracking_state("", "", "", 0) == "unknown"


@pytest.mark.parametrize(
    "bad",
    [
        b"",
        ROWS.splitlines()[0],
        ROWS + POSE,
        ROWS + b"101,2,8,1,1,1,1,0,0,0,1",
        ROWS.replace(b"7,1", b"7,0"),
        ROWS.replace(b"1.5", b"nan"),
        ROWS.replace(b"0,1\n", b"0,0\n"),
    ],
)
def test_bad_poses(bad):
    with pytest.raises(ValueError):
        usb.validate_poses(bad)


@pytest.fixture
def device(monkeypatch, tmp_path):
    frame = "local-" + UID
    doc = dict(
        schema_version=1,
        map_id="quest-native-" + UID,
        revision="r1",
        status="pending",
        sources=[dict(source_id="quest", revision="r1")],
        frame=dict(
            id=frame, unit="m", axes=["right", "up", "back"], handedness="right"
        ),
        layers=[
            dict(
                status="pending",
                source_id="quest",
                source_revision="r1",
                frame_id=frame,
            )
        ],
    )
    files = {MAP: json.dumps(doc).encode(), CSV: ROWS}
    imported = []

    def run(self, *args):
        if args == ("devices", "-l"):
            return b"SERIAL device model:Quest_3 transport_id:1\n"
        if "ls" in args:
            return "\n".join(files).encode()
        raw = files[args[-1].removeprefix(usb.ROOT)]
        if "sha256sum" in args:
            return hashlib.sha256(raw).hexdigest().encode()
        return raw

    def request(path, body=None):
        if path == "/maps":
            return {"maps": imported}
        if path == "/maps/import":
            imported.append(body)
            return {}
        assert path == "/maps/quest-native-" + UID + "/r1"
        return {"document": imported[0]}

    monkeypatch.setattr(usb, "api", request)
    monkeypatch.setattr(usb, "default_location", lambda: LOC)
    monkeypatch.setattr(usb.Receiver, "run", run)
    return (
        files,
        imported,
        lambda replay=None: usb.Receiver("adb", "SERIAL", tmp_path, replay),
    )


def test_closed_pair_only_and_idempotent_replay(device, tmp_path):
    files, imported, create = device
    listener = create()
    files[MARK + ".tmp"] = CSV.encode()
    assert listener.poll() == "waiting"
    files[MARK] = files.pop(MARK + ".tmp")
    assert create().poll() == "waiting"
    assert listener.poll() == create(MARK).poll() == "received"
    assert len(imported) == 1
    assert imported[0]["room"] == "salon" and imported[0]["status"] == "pending"
    assert imported[0]["sources"][0]["sha256"] == hashlib.sha256(files[MAP]).hexdigest()
    for name in (MAP, CSV, MARK):
        assert (tmp_path / "maps" / UID / name).read_bytes() == files[name]
    imported[0]["room"] = "other"
    assert create(MARK).poll() == "invalid"


def test_invalid_pair_and_retry(device):
    files, imported, create = device
    listener = create()
    files[MARK] = b"../../private"
    assert listener.poll() == "invalid"
    files[MARK] = CSV.encode()
    original = files[MAP]
    files[MAP] = original.replace(b"pending", b"active")
    assert create(MARK).poll() == "invalid"
    files[MAP] = original
    files[CSV] = b""
    assert create(MARK).poll() == "invalid"
    assert not imported
    files[CSV] = ROWS
    assert create(MARK).poll() == "received"


def test_new_save_after_rejection(device):
    files, imported, create = device
    listener = create()
    files["quest-" + "c" * 32 + ".ready"] = b"bad"
    assert listener.poll() == "invalid"
    files[MARK] = CSV.encode()
    assert listener.poll() == "received"
    assert len(imported) == 1


def test_transient_error_retries(device, monkeypatch):
    files, imported, create = device
    listener = create()
    files[MARK] = CSV.encode()

    def offline(doc):
        raise OSError("offline")

    with monkeypatch.context() as patch:
        patch.setattr(usb, "publish", offline)
        assert listener.poll() == "retry"
    assert listener.poll() == "received"
    assert len(imported) == 1


@pytest.mark.parametrize(
    "reply", [{}, [], {"document": {}}, {"document": {"sources": []}}]
)
def test_bad_vision_structure_retries(device, monkeypatch, reply):
    files, imported, create = device
    listener = create()
    files[MARK] = CSV.encode()
    request = usb.api
    with monkeypatch.context() as patch:
        patch.setattr(
            usb,
            "api",
            lambda path, body=None: reply
            if path.endswith("/r1")
            else request(path, body),
        )
        assert listener.poll() == "retry"
    assert listener.poll() == "received"
    assert len(imported) == 1


@pytest.mark.parametrize("reply", [{}, [], {"maps": {}}, {"maps": [{}]}])
def test_malformed_map_list_retries(monkeypatch, reply):
    monkeypatch.setattr(usb, "api", lambda path: reply)
    with pytest.raises(OSError):
        usb.map_ids()


def test_detect_incomplete_pull(device, monkeypatch):
    files, imported, create = device
    listener = create()
    files[MARK] = CSV.encode()
    run = listener.run
    monkeypatch.setattr(
        listener, "run", lambda *args: b"bad" if "sha256sum" in args else run(*args)
    )
    assert listener.poll() == "retry"
    assert not imported
    monkeypatch.setattr(listener, "run", run)
    assert listener.poll() == "received"


def test_failed_pair_does_not_block_queue(device, monkeypatch):
    files, imported, create = device
    listener = create()
    files[MARK] = CSV.encode()
    broken = "quest-" + "0" * 32 + ".ready"
    files[broken] = CSV.encode()
    receive = listener.receive

    def flaky(marker):
        if marker == broken:
            raise usb.subprocess.CalledProcessError(1, "adb")
        receive(marker)

    monkeypatch.setattr(listener, "receive", flaky)
    assert listener.poll() == "retry"
    assert len(imported) == 1
    assert broken not in listener.seen


def test_monitor_filters_and_recovers(monkeypatch, tmp_path):
    report = b""
    monkeypatch.setattr(
        watch.subprocess, "check_output", lambda *args, **kwargs: report
    )
    assert watch.read_tracking("adb", "SERIAL") == "unknown"
    report = "100.500 928 W Tracking: Images too dark\nprivate\n101\n"

    def read_state(*args):
        events.append("state")
        return "mounted"

    monkeypatch.setattr(watch, "read_state", read_state)
    times = iter((0, 0, 2, 4))
    monkeypatch.setattr(watch.time, "monotonic", lambda: next(times))
    samples = []
    path = tmp_path / "quest-usb.json"
    monkeypatch.setattr(
        watch.time, "sleep", lambda _: samples.append(json.loads(path.read_text()))
    )

    events = []

    class Clock:
        @staticmethod
        def now(tz):
            events.append("stamp")
            return watch_datetime.now(tz)

    watch_datetime = watch.datetime
    monkeypatch.setattr(watch, "datetime", Clock)

    class Listener:
        def poll(self):
            events.append("poll")
            if not samples:
                raise OSError("private")
            return "received"

    watch.watch(tmp_path, "adb", "SERIAL", 4, Listener())
    assert events == ["poll", "state", "stamp"] * 2
    assert [s["transfer"] for s in samples] == ["retry", "received"]
    assert samples[1]["tracking"] == "dark"
    assert "private" not in path.read_text()


def test_local_vision_only(monkeypatch):
    calls = []

    class Local:
        status = 200

        def __init__(self, host, port, timeout):
            assert (host, port) == ("127.0.0.1", 8800)

        def request(self, method, path, body, headers):
            calls.append((method, path))

        def getresponse(self):
            return self

        def read(self):
            return b'{"ok":true}'

        def close(self):
            calls.append("closed")

    monkeypatch.setattr(usb.http.client, "HTTPConnection", Local)
    assert usb.api("/maps/import", {}) == {"ok": True}
    Local.status = 302
    with pytest.raises(OSError):
        usb.api("/maps")
    assert calls == [
        ("POST", "/api/vision/v1/maps/import"),
        "closed",
        ("GET", "/api/vision/v1/maps"),
        "closed",
    ]

    monkeypatch.setattr(Local, "read", lambda self: b"{")
    Local.status = 200
    with pytest.raises(OSError):
        usb.api("/maps")
    Local.status = 422
    with pytest.raises(ValueError):
        usb.api("/maps/import", {})


def test_ambiguous_defaults_fail_closed(monkeypatch):
    room = dict(id="salon", is_default=True)
    level = dict(id="one", is_default=True, rooms=[room])
    building = dict(id="home", is_default=True, levels=[level])
    monkeypatch.setattr(usb, "api", lambda path: {"buildings": [building]})
    assert usb.default_location() == LOC
    level["rooms"].append(dict(id="other", is_default=True))
    with pytest.raises(ValueError):
        usb.default_location()
