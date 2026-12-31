"""Publish Quest power and foreground mode to the local monitor. Never send input."""

import argparse
import http.client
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


def tracking_state(dump, focus, logs, now):
    levels = [line for line in dump.splitlines() if "Tracking Level:" in line]
    if (
        levels
        and "6DOF (PosTracked=1, PosValid=1, OrientTracked=1, OrientValid=1)"
        in levels[-1]
    ):
        window = re.search(r"= Window Focus =\s*Process:\s+(\S+)", focus)
        if window and window[1] == "pl.venom.xr.scan":
            return "scanner"
        if "OculusLinkAvailableDialogActivity" in focus:
            return "link_prompt"
        return "position"
    static = False
    for line in logs.splitlines():
        stamp = re.match(r"\s*(\d+(?:\.\d+)?)\s", line)
        if stamp and 0 <= now - float(stamp[1]) <= 8:
            if "Images too dark" in line:
                return "dark"
            if "VioInitialization: Skipping: Device is static" in line:
                static = True
    if static:
        return "static"
    return "rotation" if levels and "3DOF" in levels[-1] else "unknown"


def read_tracking(adb, serial):
    # Filter on device. Never persist full tracking reports or Android logs.
    command = (
        "dumpsys tracking | grep 'Tracking Level:' | tail -1; "
        "dumpsys vrfocus | grep -A1 'Window Focus' | head -2; "
        "dumpsys activity activities | grep 'topResumedActivity=.*OculusLinkAvailableDialogActivity' | head -1; "
        'logcat -d -v epoch -T "$(($(date +%s)-9)).000" -s Tracking:V '
        "| grep -E 'Images too dark|VioInitialization: Skipping: Device is static'; date +%s"
    )
    try:
        report = subprocess.check_output(
            [adb, "-s", serial, "shell", command],
            timeout=5,
            stderr=subprocess.DEVNULL,
            text=True,
            errors="replace",
        )
        return tracking_state(report, report, report, int(report.splitlines()[-1]) + 1)
    except (OSError, subprocess.SubprocessError, IndexError, ValueError):
        return "unknown"


def watch(directory, adb, serial, seconds, receiver=None):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = directory / "quest-usb.json"
    temp = directory / f".quest-usb-{os.getpid()}.tmp"
    until = time.monotonic() + seconds
    previous = None
    while time.monotonic() < until:
        sample = {}
        if receiver:
            try:
                sample["transfer"] = receiver.poll()
            except (OSError, subprocess.SubprocessError, http.client.HTTPException):
                sample["transfer"] = "retry"
        state = read_state(adb, serial)
        sample["state"] = state
        if state in ("mounted", "override", "unmounted", "browser"):
            sample["tracking"] = read_tracking(adb, serial)
        received = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        row = json.dumps({"received": received, **sample})
        with temp.open("x") as stream:
            stream.write(row)
        temp.replace(path)
        if sample != previous:
            print(row, flush=True)
            previous = sample
        time.sleep(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=1800)
    parser.add_argument(
        "--receive-maps",
        action="store_true",
        help="Import new completed USB exports into the default Vision room",
    )
    parser.add_argument(
        "--replay", help="Also retry one exact quest-<id>.ready filename"
    )
    args = parser.parse_args()
    if not os.getenv("ANDROID_SERIAL") or not 1 <= args.seconds <= 3600:
        parser.error("Set ANDROID_SERIAL and select a duration of 1–3600 seconds")
    directory = Path.home() / ".local/state/venom-xr"
    adb, serial = os.getenv("ADB", "adb"), os.environ["ANDROID_SERIAL"]
    receiver = None
    if args.replay and not args.receive_maps:
        parser.error("--replay requires --receive-maps")
    if args.receive_maps:
        if __package__:
            from .quest_usb_maps import Receiver
        else:
            from quest_usb_maps import Receiver
        try:
            receiver = Receiver(adb, serial, directory, args.replay)
        except (
            ValueError,
            KeyError,
            OSError,
            subprocess.SubprocessError,
            http.client.HTTPException,
        ):
            parser.error(
                "Check paired Quest 3, export name and default Vision location"
            )
    watch(directory, adb, serial, args.seconds, receiver)
