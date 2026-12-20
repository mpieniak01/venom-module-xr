"""Explicit integration test after Chromium installation. No network or hardware."""

import json
import subprocess
from pathlib import Path

pytest_plugins = ("test_safety_5a",)


def test_replay_quest_course(rig, stream, api):
    from test_safety_5a import PREFIX

    # Collect a fresh trace with emulated Touch input from IWER.
    result = subprocess.run(
        ["node", "tests/web/physical-panel.mjs", "--trace-course"],
        cwd=Path(__file__).resolve().parents[1],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
        timeout=90,
    )
    lines = result.stdout.splitlines()
    for line in lines:
        if not line.startswith("COURSE "):
            print(line)
    calls = json.loads(next(line[7:] for line in lines if line.startswith("COURSE ")))
    pilot, robot = rig
    robot.battery, robot.battery_at = 80, 0
    robot.poll_limit = len(calls) + 10
    actual, expected = [], []
    token = ""
    directions = {"forward": 270, "backward": 90, "left": 174, "right": 14}

    def drive(**frame):
        assert frame["left_waist"] == frame["right_waist"]
        actual.append((frame["speed"], frame["radian"], frame["left_waist"]))

    def advance():
        nonlocal token
        if robot.polls > len(calls):
            pilot.media = None
            pilot.submit("close", {})
            return
        call = calls[robot.polls - 1]
        if call == "stop":
            assert api.post(PREFIX + "/stop").status_code == 202
            token = ""
            if expected and expected[-1][0]:
                expected.append((0, 0, expected[-1][2]))
            return
        # Substitute only the in-memory token. Preserve each requested action,
        # frame number and the absence of a token on the first neutral after STOP.
        assert bool(call["token"]) == bool(token)
        response = api.post(PREFIX + "/teleop", json={**call, "token": token})
        assert response.status_code == 200, (robot.polls, call, response.text)
        token = response.json()["token"]
        if call["intent"] == "move":
            direction = call["direction"]
            offset = round(45 * call.get("steer", 0) / 100)
            angle = directions[direction] + (-offset if direction == "backward" else offset)
            expected.append((call["speed"], angle, call["head"]))

    robot.drive = drive
    robot.on_poll = advance
    pilot.drive_session(robot)
    assert expected and expected[-1][0] == 0
    assert actual[:len(expected)] == expected
    assert all(speed == 0 for speed, _, _ in actual[len(expected):])
    assert not pilot.control
    print(f"SDK replay: {len(calls)} requests, {len(expected)} wheel/pose packets including "
          f"{sum(speed == 0 for speed, _, _ in expected)} stops")
