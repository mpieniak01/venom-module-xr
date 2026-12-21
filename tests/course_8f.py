"""Replay actual IWER requests through the local Pi executor and FakeAdapter."""

import json
import os
import subprocess
import time
from pathlib import Path

import pytest

from apps.motion import manual_settings
from common.motion_commands import normalize_control
from services.safety_contract import command_envelope

pytest_plugins = ("motion_fakes",)


def sign(value):
    return int(value > 0) - int(value < 0)


@pytest.mark.parametrize(
    ("script", "flags", "direction_count"),
    [
        ("rider-quest.mjs", [], 8),
        ("rider-device-mock.mjs", [], 4),
        ("rider-device-mock.mjs", ["--touch"], 4),
    ],
    ids=["demo", "desktop", "touch"],
)
def test_rider_xr_replay(executor, monkeypatch, script, flags, direction_count):
    from motion_fakes import FakeAdapter
    from test_held_motion import advance

    process = subprocess.run(
        ["node", f"tests/web/{script}", *flags, "--trace-course"],
        cwd=Path(__file__).resolve().parents[1],
        env={**os.environ, "PYTHONPATH": "", "ENV_FILE": "/dev/null"},
        stdout=subprocess.PIPE,
        text=True,
        check=True,
        timeout=90,
    )
    lines = process.stdout.splitlines()
    calls = json.loads(next(line[7:] for line in lines if line.startswith("COURSE ")))
    for line in lines:
        if not line.startswith("COURSE "):
            print(line)
    instance, clock = executor
    assert isinstance(instance.adapter, FakeAdapter)
    monkeypatch.setattr(time, "time", clock)
    assert calls[0]["action"] == "arm" and calls[-1]["action"] == "stop"
    directions = set()
    for request in calls:
        # Keep panel identity, sequence and TTL. Rebind the session and clock
        # to this independent in-memory executor instead of replaying old grants.
        if request["action"] != "stop":
            request.update(
                generation=instance.gate.generation,
                ts=clock(),
                settings_revision=manual_settings.read()["revision"],
            )
        row = command_envelope(normalize_control(request))
        ack = instance.apply(row)
        assert ack["accepted"], (request, ack)
        if request.get("mode") == "hold":
            axes = request["analog"]
            expected = (sign(axes["vx"]), sign(axes["yaw"]))
            target = (sign(instance.controller.t_lx), sign(instance.controller.t_az))
            assert target == expected
            directions.add(target)
            advance(instance, clock, 0.12)
        elif request.get("mode") == "release":
            advance(instance, clock, 0.52)
            assert instance.controller.stopped
    assert instance.gate.state == "DISARMED"
    assert instance.controller.stopped
    assert len(directions) == direction_count
    assert any(event[0] == "move" for event in instance.adapter.calls)
