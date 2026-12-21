import runpy
import subprocess
import sys
from pathlib import Path
from unittest.mock import Mock, call

import pytest

from scripts import quest_usb_restore as usb

SERIAL = "TEST123"
QUEST = f"{SERIAL} device product:eureka model:Quest_3 device:eureka transport_id:5"
READY = "UsbFfs tcp:3300 tcp:3300\n"
OTHER = "UsbFfs tcp:4100 tcp:3300\n"
LIST = call("-s", SERIAL, "reverse", "--list")
ADD = call("-s", SERIAL, "reverse", "--no-rebind", "tcp:3300", "tcp:3300")
DEVICES = call("devices", "-l")


@pytest.mark.parametrize(
    "serial", ["192.168.1.2:5555", "adb-foo._adb-tls-connect._tcp", "", "-d"]
)
def test_refuse_non_usb_serial(serial):
    adb = Mock()
    with pytest.raises(ValueError):
        usb.check(adb, serial)
    adb.assert_not_called()


@pytest.mark.parametrize(
    "listing",
    [
        "",
        QUEST.replace(SERIAL, "OTHER123"),
        QUEST.replace("Quest_3", "Pixel"),
        QUEST.replace("device ", "offline "),
        QUEST.replace("device ", "unauthorized "),
        QUEST.replace("transport_id:5", ""),
        QUEST + "\n" + QUEST,
    ],
)
def test_never_select_wrong_or_unpaired_device(listing):
    adb = Mock(return_value=listing)
    assert usb.check(adb, SERIAL) == (None, "waiting for paired Quest 3")
    assert adb.mock_calls == [DEVICES]


def test_install_once_after_connection_and_again_on_new_transport():
    devices = f"List of devices attached\nOTHER device model:Phone\n{QUEST}\n"
    adb = Mock(
        side_effect=[
            devices,
            OTHER,
            "",
            OTHER + READY,
            devices,
            QUEST.replace("transport_id:5", "transport_id:6"),
            "",
            "",
            READY,
        ]
    )
    first, status = usb.check(adb, SERIAL)
    assert (first, status) == ("transport_id:5", "restored")
    assert usb.check(adb, SERIAL, first) == (first, None)
    assert usb.check(adb, SERIAL, first) == ("transport_id:6", "restored")
    assert adb.mock_calls == [
        DEVICES,
        LIST,
        ADD,
        LIST,
        DEVICES,
        DEVICES,
        LIST,
        ADD,
        LIST,
    ]


@pytest.mark.parametrize(
    ("existing", "status"),
    [
        (READY, "ready"),
        ("UsbFfs tcp:3300 tcp:9999", "custom mapping preserved"),
    ],
)
def test_preserve_existing_mapping(existing, status):
    adb = Mock(side_effect=[QUEST, OTHER + existing])
    assert usb.check(adb, SERIAL) == ("transport_id:5", status)
    assert adb.mock_calls == [DEVICES, LIST]


def test_dont_cache_unconfirmed_mapping():
    adb = Mock(side_effect=[QUEST, "", "", ""])
    assert usb.check(adb, SERIAL) == (None, "tunnel not confirmed")


def test_retry_race_and_exit_on_uninstall(monkeypatch, tmp_path):
    adb = Mock(
        side_effect=[
            QUEST,
            "",
            subprocess.CalledProcessError(1, ["adb"]),
            QUEST,
            "UsbFfs tcp:3300 tcp:1234",
            QUEST,
        ]
    )
    shortcut = Mock()
    shortcut.is_file.side_effect = [True, True, True, False]
    monkeypatch.setattr(usb, "run_adb", adb)
    monkeypatch.setattr(usb, "__file__", str(tmp_path / "usb.py"))
    monkeypatch.setattr(usb.time, "sleep", Mock())
    usb.watch(SERIAL, shortcut)
    assert adb.mock_calls == [DEVICES, LIST, ADD, DEVICES, LIST, DEVICES]
    assert "custom mapping preserved" in (tmp_path / "usb-status.txt").read_text()


def test_run_only_sdk_adb(monkeypatch, tmp_path):
    run = Mock(return_value=Mock(stdout="devices"))
    monkeypatch.setattr(subprocess, "run", run)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert usb.run_adb("devices", "-l") == "devices"
    assert run.call_args.args[0] == [
        str(tmp_path / "Android/Sdk/platform-tools/adb.exe"),
        "devices",
        "-l",
    ]
    assert run.call_args.kwargs["check"] is True
    assert run.call_args.kwargs["timeout"] == 6


def test_login_instance_lock_without_adb(monkeypatch, tmp_path):
    windows = Mock()
    monkeypatch.setitem(sys.modules, "msvcrt", windows)
    script = tmp_path / "usb.py"
    script.write_bytes(Path(usb.__file__).read_bytes())
    # No shortcut means this login task should immediately exit.
    args = [str(script), "--serial", SERIAL, "--shortcut", str(tmp_path / "absent.lnk")]
    monkeypatch.setattr(sys, "argv", args)
    adb = Mock()
    monkeypatch.setattr(subprocess, "run", adb)
    runpy.run_path(str(script), run_name="__main__")
    assert windows.locking.call_count == 1
    windows.locking.side_effect = OSError("already locked")
    with pytest.raises(SystemExit, match="already running"):
        runpy.run_path(str(script), run_name="__main__")
    adb.assert_not_called()
