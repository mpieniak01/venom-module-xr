"""Publish Quest power and foreground mode to the local monitor. Never send input."""

import argparse
import json
import os
import re
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path


def state_of(dump):
    fields = dict(line.split(": ", 1) for line in dump.splitlines() if ": " in line)
    proximity = fields.get("Virtual proximity state")
    if proximity in {"CLOSE", "FAR"}:
        return "override"
    if proximity != "DISABLED":
        return "unknown"
    return {
        "STANDBY": "standby",
        "HEADSET_UNMOUNTED": "unmounted",
        "HEADSET_MOUNTED": "mounted",
    }.get(fields.get("State"), "unknown")


def mounted_mode(dump):
    """Use only the system's top activity, never app history or a lower display."""
    first = None
    for line in dump.splitlines():
        match = re.match(r"\s*m?(top)?ResumedActivity\s*[:=]\s*(.*)", line, re.I)
        if not match:
            continue
        if match[1]:
            first = match[2]
            break
        if first is None:
            first = match[2]
    if not first:
        return "mounted"
    component = re.search(r"(?<!\S)([\w.]+/[\w.$]+)(?=\s|}|$)", first)
    if not component:
        return "mounted"
    if component[1] == "com.oculus.xrstreamingclient/.MainActivity":
        return "link"
    if component[1].startswith("com.oculus.browser/"):
        return "browser"
    return "mounted"


def _dumpsys(adb, serial, *service):
    try:
        return subprocess.check_output(
            [adb, "-s", serial, "shell", "dumpsys", *service],
            stderr=subprocess.DEVNULL,
            timeout=4,
            text=True,
            errors="replace",
        )
    except (OSError, subprocess.SubprocessError):
        return None


def read_state(adb, serial):
    dump = _dumpsys(adb, serial, "vrpowermanager")
    state = state_of(dump) if dump is not None else "unavailable"
    if state != "mounted":
        return state
    return mounted_mode(_dumpsys(adb, serial, "activity", "activities") or "")


def watch(directory, adb, serial, seconds):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = directory / "quest-usb.json"
    temp = directory / f".quest-usb-{os.getpid()}.tmp"
    until = time.monotonic() + seconds
    previous = None
    while time.monotonic() < until:
        state = read_state(adb, serial)
        received = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        row = json.dumps({"received": received, "state": state})
        with temp.open("x") as stream:
            stream.write(row)
        temp.replace(path)
        if state != previous:
            print(row, flush=True)
            previous = state
        time.sleep(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=1800)
    args = parser.parse_args()
    if not os.getenv("ANDROID_SERIAL") or not 1 <= args.seconds <= 3600:
        parser.error("Set ANDROID_SERIAL and select a duration of 1–3600 seconds")
    watch(
        Path.home() / ".local/state/venom-xr",
        os.getenv("ADB", "adb"),
        os.environ["ANDROID_SERIAL"],
        args.seconds,
    )
