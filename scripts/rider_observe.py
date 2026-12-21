"""Observe a live operator trial. No camera switching or control requests."""

import argparse
import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx


def shift(before, after):
    """Median displacement of broadly distributed inliers, in pixels."""
    import cv2
    import numpy as np

    if before is None or after is None or before.shape != after.shape:
        return None
    points = cv2.goodFeaturesToTrack(before, 200, 0.015, 8)
    if points is None or len(points) < 20:
        return None
    moved, ok, error = cv2.calcOpticalFlowPyrLK(before, after, points, None)
    valid = (ok[:, 0] == 1) & (error[:, 0] < 18)
    src, dst = points[valid, 0], moved[valid, 0]
    if len(src) < max(18, len(points) * 0.6):
        return None
    matrix, mask = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=2)
    if matrix is None:
        return None
    good = mask[:, 0] == 1
    height, width = before.shape
    cells = (src[good] / [width, height] * 3).astype(int)
    if good.mean() < 0.7 or len(np.unique(cells, axis=0)) < 6:
        return None
    return float(np.median(np.linalg.norm(dst[good] - src[good], axis=1)))


def frame_key(headers, elapsed_ms):
    def h(field):
        return headers.get("x-rider-" + field, "")

    seq = int(h("sequence") or 0)
    origin = h("camera-session"), h("transport-epoch"), h("pipeline-revision")
    if (
        h("source") == "pi-camera"
        and h("stale") == h("placeholder") == "false"
        and h("frame-age-source") in ("capture", "pi-status-anchor-plus-host-elapsed")
        and 0 <= float(h("frame-age-ms") or -1) < 300 - elapsed_ms
        and seq > 0
        and all(origin)
        and h("frame-id") == f"{origin[0]}-{seq}"
        and headers.get("content-type") == "image/jpeg"
    ):
        return origin, seq
    return None


def nonzero(value):
    return type(value) in (int, float) and math.isfinite(value) and value != 0


def matching_motion(ack, panel):
    # Older executors omit mode. On release the requested axes are zero
    # even while SDK output is still decelerating.
    requested = ack.get("requested") or {}
    output = ack.get("output") or {}
    modes = ack.get("mode"), requested.get("mode")
    has_axes = "vx" in requested or "yaw" in requested
    active = (
        not has_axes or nonzero(requested.get("vx")) or nonzero(requested.get("yaw"))
    )
    return bool(
        active
        and all(mode in (None, "hold") for mode in modes)
        and (nonzero(output.get("lx")) or nonzero(output.get("az")))
        and panel
        and str(ack.get("panel_id", ""))[:8] == panel
        and ack.get("action") == "move"
        and ack.get("source") == "manual"
        and ack.get("execution_context") == "panel"
        and ack.get("accepted") is True
        and ack.get("status") == "executed"
    )


def read_safety(client, session):
    try:
        res = client.get("/status?section=navigation")
        if res.status_code in (408, 429) or res.is_server_error:
            return None
        data = res.raise_for_status().json()
    except (httpx.TransportError, ValueError):
        return None
    conn = data.get("connection") if isinstance(data, dict) else None
    if not conn:
        return None
    if conn.get("session") != session or conn.get("device_id") != "rider-pi":
        raise RuntimeError("Changed device")
    control = data.get("control") or {}
    state = (control.get("data", control) or {}).get("safety")
    if not state or state.get("stale") is not False:
        return None
    if state.get("simulated") is not False:
        raise RuntimeError("Invalid status")
    return state


def confirmed_stop(state):
    sdk = state.get("sdk_output") or {}
    return (
        state.get("state") == "DISARMED"
        and state.get("moving") is False
        and sdk.get("stopped") is True
        and sdk.get("linear_step") == sdk.get("turn_step") == 0
    )


def daily_log(directory):
    """Tail from launch. The first record of a new UTC day creates the file."""
    def today():
        return directory / (datetime.now(timezone.utc).date().isoformat() + ".jsonl")

    path = today()
    try:
        offset = path.stat().st_size
    except FileNotFoundError:
        offset = 0

    def poll():
        nonlocal path, offset
        current = today()
        if current != path:
            path, offset = current, 0
        try:
            stream = path.open("rb")
        except FileNotFoundError:
            return
        with stream:
            stream.seek(offset)
            while (line := stream.readline()).endswith(b"\n"):
                offset = stream.tell()
                yield json.loads(line)

    return poll


def observe(client, poll, seconds):
    import cv2
    import numpy as np

    cv2.setNumThreads(1)
    cfg = client.get("/config").raise_for_status().json()
    if cfg["device_id"] != "rider-pi" or cfg["device_guard_version"] != 1:
        raise RuntimeError("Select Rider-Pi first")
    client.headers.update(
        {k: cfg["session"] for k in ("X-Rider-Session", "X-Rider-Device-Session")}
    )
    start = time.monotonic()
    seen, holds, shifted = set(), [], []
    panel = previous = key = last = None
    captured = deadline = check = 0
    count = measured = gaps = 0
    stopped = baseline = False
    while time.monotonic() - start < seconds:
        for row in poll():
            report = row.get("riderAck")
            if report and row.get("quest") and not row.get("emulated"):
                if panel and panel != report["panel"]:
                    raise RuntimeError("Overlapping sessions")
                if last and bool(last.get("usbKeys")) != bool(row.get("usbKeys")):
                    raise RuntimeError("Changed input source")
                panel = report["panel"]
                if not last or last["seq"] < row["seq"]:
                    last = row
                    if row["event"] == "end":
                        stopped = False
                        check = 0
                    deadline = time.monotonic() + 2
        now = time.monotonic()
        if now >= check:
            state = read_safety(client, cfg["session"])
            now = time.monotonic()
            check = now + (0.25 if panel else 0.7)
            stopped = state is not None and confirmed_stop(state)
            if state is None:
                gaps += 1
            else:
                acks = state.get("recent_acks") or []
                for ack in acks.values() if isinstance(acks, dict) else acks:
                    rid = ack.get("request_id")
                    if not rid or rid in seen:
                        continue
                    seen.add(rid)
                    if baseline and matching_motion(ack, panel):
                        holds.append(now)
                baseline = True
                if last and last["event"] == "end" and stopped:
                    break
        if not panel or now > deadline or not last["frames"]:
            time.sleep(0.08)
            continue
        t = time.monotonic()
        try:
            res = client.get("/camera/raw")
        except httpx.TransportError:
            previous = None
            time.sleep(0.045)
            continue
        now = time.monotonic()
        fresh = frame_key(res.headers, (now - t) * 1000) if res.is_success else None
        if fresh and fresh != key:
            if key and (fresh[0] != key[0] or fresh[1] < key[1]):
                raise RuntimeError("Camera reset")
            gray = cv2.imdecode(
                np.frombuffer(res.content, np.uint8), cv2.IMREAD_GRAYSCALE
            )
            if gray is not None:
                count += 1
                delta = shift(previous, gray) if key and now - captured < 0.3 else None
                if delta is not None:
                    measured += 1
                    if delta >= 1.5:
                        shifted.append(now)
                previous, key, captured = gray, fresh, now
        time.sleep(0.045)
    aligned = sum(any(abs(t - h) <= 0.45 for h in holds) for t in shifted)
    ack = last["riderAck"] if last else {}
    usb = bool(last and last.get("usbKeys"))
    matched = bool(
        last
        and last["event"] == "end"
        and last["jointSamples"]
        and last["riderHolds"]
        and ack["arm"]
        and ack["stop"]
        and not ack["error"]
        and aligned >= 2
        and stopped
    )
    print(
        json.dumps(
            dict(
                panel=panel,
                usbKeys=usb,
                inputSource="usb-keyboard" if usb else "quest-touch" if last else None,
                statusGaps=gaps,
                touchCorrelated=matched and not usb,
                xr=ack,
                piMotionAcks=len(holds),
                frames=count,
                trackedPairs=measured,
                shiftedPairs=len(shifted),
                nearHold=aligned,
                stopped=stopped,
                correlated=matched,
                physical="unverified",
            )
        )
    )
    return 0 if matched else 2


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--seconds", type=int, default=60, choices=range(5, 181), metavar="5..180"
    )
    args = parser.parse_args()
    records = daily_log(Path.home() / ".local/state/venom-xr")
    with httpx.Client(
        base_url="http://127.0.0.1:8800/api/v1/rider", timeout=2, trust_env=False
    ) as http:
        raise SystemExit(observe(http, records, args.seconds))
