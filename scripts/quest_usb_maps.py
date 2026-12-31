"""Opt-in Quest 3 file receiver. Keep originals local and import only pending maps."""

import csv
import hashlib
import http.client
import io
import json
import math
import re
import subprocess
from pathlib import Path

if __package__:
    from .quest_usb_restore import serial_number, transport_id
else:
    from quest_usb_restore import serial_number, transport_id

ROOT = "/sdcard/Android/data/pl.venom.xr.scan/files/"
MARKER = re.compile(r"quest-([0-9a-f]{32})\.ready")
POSES = re.compile(r"quest-hardware-[0-9a-f]{32}\.csv")
HEADER = "utc_ms,elapsed_s,epoch,tracked,x,y,z,qx,qy,qz,qw".split(",")


def api(path, body=None):
    connection = http.client.HTTPConnection("127.0.0.1", 8800, timeout=8)
    try:
        payload = None if body is None else json.dumps(body, allow_nan=False).encode()
        connection.request(
            "GET" if body is None else "POST",
            "/api/vision/v1" + path,
            payload,
            {"Content-Type": "application/json"},
        )
        response = connection.getresponse()
        if response.status in (400, 409, 413, 422):
            raise ValueError(f"Vision rejected map (HTTP {response.status})")
        if response.status not in (200, 201):
            raise OSError(f"Vision HTTP {response.status}")
        try:
            return json.load(response)
        except (ValueError, RecursionError) as exc:
            raise OSError("Malformed Vision response") from exc
    finally:
        connection.close()


def default_location():
    location = {}
    node = api("/locations")
    for key in ("building", "level", "room"):
        (node,) = [item for item in node[key + "s"] if item.get("is_default") is True]
        location[key] = node["id"]
    return location


def validate_poses(raw):
    rows = csv.reader(io.StringIO(raw.decode("ascii")), strict=True)
    if next(rows, []) != HEADER:
        raise ValueError("Invalid pose header")
    epoch = None
    last = -1
    for index, row in enumerate(rows):
        if len(row) != 11 or index >= 7200 or row[3] != "1":
            raise ValueError("Missing or invalid tracking")
        values = list(map(float, row))
        if (
            not all(map(math.isfinite, values))
            or not row[0].isdigit()
            or not row[2].isdigit()
            or epoch not in (None, row[2])
            or values[1] <= last
            or abs(sum(x * x for x in values[7:]) - 1) > 0.002
        ):
            raise ValueError("Invalid tracking continuity")
        epoch, last = row[2], values[1]
    if epoch is None:
        raise ValueError("Empty trajectory")


def document(raw, uid, location):
    doc = json.loads(raw)
    (source,) = doc["sources"]
    frame = doc["frame"]
    if (
        doc["map_id"] != "quest-native-" + uid
        or doc["revision"] != "r1"
        or doc["status"] != "pending"
        or doc["schema_version"] != 1
        or source["source_id"] != "quest"
        or source["revision"] != "r1"
        or frame["id"] != "local-" + uid
        or frame["unit"] != "m"
        or frame["axes"] != ["right", "up", "back"]
        or frame["handedness"] != "right"
        or not doc["layers"]
        or any(
            layer["status"] != "pending"
            or layer["source_id"] != "quest"
            or layer["source_revision"] != "r1"
            or layer["frame_id"] != frame["id"]
            for layer in doc["layers"]
        )
    ):
        raise ValueError("Unexpected Quest map")
    doc.update(location)
    source["sha256"] = hashlib.sha256(raw).hexdigest()
    return doc


def map_ids():
    try:
        items = api("/maps")["maps"]
        if isinstance(items, list):
            ids = [item["map_id"] for item in items]
            if all(isinstance(uid, str) and uid for uid in ids):
                return ids
    except (KeyError, TypeError) as exc:
        raise OSError("Malformed Vision map list") from exc
    raise OSError("Malformed Vision map list")


def revision_identity(saved):
    try:
        fields = tuple(
            saved[key]
            for key in ("map_id", "revision", "status", "building", "level", "room")
        )
        digest = saved["sources"][0]["sha256"]
        if isinstance(saved["layers"], list) and all(
            isinstance(field, str) and field for field in (*fields, digest)
        ):
            return fields, digest, len(saved["layers"])
    except (KeyError, TypeError, IndexError) as exc:
        raise OSError("Malformed Vision map revision") from exc
    raise OSError("Malformed Vision map revision")


def publish(doc):
    uid = doc["map_id"]
    if uid not in map_ids():
        api("/maps/import", doc)
    response = api(f"/maps/{uid}/r1")
    if not isinstance(response, dict) or "document" not in response:
        raise OSError("Missing Vision map revision")
    if revision_identity(response["document"]) != revision_identity(doc):
        raise ValueError("Conflicting map revision")


class Receiver:
    def __init__(self, adb, serial, directory, replay=None):
        self.adb = adb
        self.serial = serial_number(serial)
        self.directory = Path(directory) / "maps"
        self.location = default_location()
        self.seen = self.markers()
        if replay:
            self.seen.remove(replay)
        self.status = "waiting"

    def run(self, *args):
        return subprocess.check_output(
            [self.adb, *args], timeout=10, stderr=subprocess.DEVNULL
        )

    def markers(self):
        if not transport_id(self.run("devices", "-l").decode(), self.serial):
            raise OSError("Paired USB Quest 3 unavailable")
        files = (
            self.run("-s", self.serial, "shell", "ls", "-1", ROOT).decode().splitlines()
        )
        return {name for name in files if MARKER.fullmatch(name)}

    def pull(self, name, limit):
        path = ROOT + name
        device = ("-s", self.serial)
        checksum = self.run(*device, "shell", "sha256sum", path).split()
        data = self.run(*device, "exec-out", "head", "-c", str(limit + 1), path)
        if len(data) > limit:
            raise ValueError("USB export too large")
        if not checksum or hashlib.sha256(data).hexdigest().encode() != checksum[0]:
            raise OSError("Incomplete USB transfer")
        return data

    def receive(self, marker):
        uid = MARKER.fullmatch(marker)[1]
        pair = self.pull(marker, 128)
        poses = pair.decode("ascii")
        if not POSES.fullmatch(poses):
            raise ValueError("Invalid completion marker")
        name = f"quest-{uid}.json"
        raw = self.pull(name, 16 * 1024 * 1024)
        trajectory = self.pull(poses, 2 * 1024 * 1024)
        validate_poses(trajectory)
        doc = document(raw, uid, self.location)
        folder = self.directory / uid
        folder.mkdir(parents=True, mode=0o700, exist_ok=True)
        for file, data in ((name, raw), (poses, trajectory), (marker, pair)):
            target = folder / file
            if target.exists():
                if target.read_bytes() != data:
                    raise ValueError("Conflicting USB archive")
                continue
            temporary = folder / (file + ".part")
            temporary.write_bytes(data)
            temporary.replace(target)
        publish(doc)

    def poll(self):
        failed = retry = False
        for marker in sorted(self.markers() - self.seen):
            try:
                self.receive(marker)
            except (OSError, subprocess.SubprocessError, http.client.HTTPException):
                retry = True
                continue
            except (
                ValueError,
                KeyError,
                TypeError,
                IndexError,
                RecursionError,
                csv.Error,
            ):
                failed = True
            else:
                self.status = "received"
            # Closed pairs are immutable. Explicit replay can recheck a rejected pair.
            self.seen.add(marker)
        if failed:
            self.status = "invalid"
        return "retry" if retry else self.status
