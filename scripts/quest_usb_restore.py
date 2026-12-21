"""Restore only the Venom USB tunnel on first sight of a paired Quest 3.

Run install_quest_usb.ps1 on Windows for per-user login startup. No browser,
headset power, robot or Wi-Fi commands. Removing the shortcut stops the watcher.
"""

import argparse
import os
import re
import subprocess
import time
from pathlib import Path

PORT = "tcp:3300"


def serial_number(value):
    if not re.fullmatch(r"[a-zA-Z0-9]{6,64}", value):
        raise ValueError("Expected a USB serial number")
    return value


def transport_id(listing, serial):
    rows = [
        line.split() for line in listing.splitlines() if line.split()[:1] == [serial]
    ]
    if len(rows) != 1:
        return None
    fields = rows[0]
    if fields[1:2] != ["device"] or "model:Quest_3" not in fields:
        return None
    return next((f for f in fields if re.fullmatch(r"transport_id:[0-9]+", f)), None)


def mapping(listing):
    for row in listing.splitlines():
        fields = row.split()
        if fields[1:2] == [PORT]:
            return "ready" if fields[2:] == [PORT] else "custom mapping preserved"
    return None


def check(adb, serial, previous=None):
    """Return (connected transport, status), retry transient errors next poll."""
    serial_number(serial)
    current = transport_id(adb("devices", "-l"), serial)
    if not current:
        return None, "waiting for paired Quest 3"
    if current == previous:
        return current, None
    args = ("-s", serial, "reverse")
    status = mapping(adb(*args, "--list"))
    if status:
        return current, status
    adb(*args, "--no-rebind", PORT, PORT)
    status = mapping(adb(*args, "--list"))
    if status != "ready":
        return None, "tunnel not confirmed"
    return current, "restored"


def run_adb(*args):
    adb = Path(os.environ["LOCALAPPDATA"]) / "Android/Sdk/platform-tools/adb.exe"
    return subprocess.run(
        [str(adb), *args],
        capture_output=True,
        text=True,
        errors="replace",
        timeout=6,
        check=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ).stdout


def watch(serial, shortcut):
    previous = last = None
    while shortcut.is_file():
        try:
            previous, status = check(run_adb, serial, previous)
        except (OSError, subprocess.SubprocessError) as error:
            previous, status = None, f"ADB {type(error).__name__}, retrying"
        if status and status != last:
            Path(__file__).with_name("usb-status.txt").write_text(
                f"{time.strftime('%Y-%m-%d %H:%M:%S')} {status}\n", encoding="utf-8"
            )
            last = status
        time.sleep(5)


if __name__ == "__main__":
    import msvcrt

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True, type=serial_number)
    parser.add_argument("--shortcut", required=True, type=Path)
    options = parser.parse_args()
    with Path(__file__).with_name("usb.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise SystemExit("Venom XR USB is already running")
        watch(options.serial, options.shortcut)
