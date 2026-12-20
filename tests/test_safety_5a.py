"""5A–5C: verify the manual pilot with a deterministic clock and no device."""

import json
import subprocess
from collections import deque
from pathlib import Path
from threading import Event
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

# Standalone XR has no robot dependencies. Run these checks in Venom's venv.
sdk = pytest.importorskip("loona_robot.controller")
battery = pytest.importorskip("venom_module_loona.battery")
routes = pytest.importorskip("venom_module_loona.api.routes")


class Transport:
    mode = sdk.PILOT_MODE
    posture = 50000
    battery = battery_at = firmware = volume = brightness = None
    now = 0.0
    polls = 0

    def __init__(self):
        self.writes = []
        self.on_poll = None

    def request_readings(self, *, details):
        pass  # No telemetry response from the in-memory transport.

    def steer(self, angle=None, **_):
        self.writes.append((self.now, angle))

    def receive_until(self, _receive, wait):
        self.polls += 1
        assert self.polls < 50, "unexpected pilot loop"
        self.now += wait
        if self.on_poll:
            self.on_poll()
        if self.writes and self.writes[-1][1] is None and not self.on_poll:
            # Finish the in-memory loop after observing the zero-speed write.
            self.now += sdk.PANEL_TIMEOUT + 1


@pytest.fixture
def rig(monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Tests must never open a pilot connection or load device config")

    robot = Transport()
    monkeypatch.setattr(sdk, "connect_device", forbidden)
    monkeypatch.setattr(sdk, "time", SimpleNamespace(monotonic=lambda: robot.now))
    monkeypatch.setattr(routes.LoonaService, "load", forbidden)
    pilot = battery.BatteryPilot("offline.invalid", reader_factory=forbidden)
    pilot.phase = "active"
    pilot.session_operation = "offline"
    pilot.mode, pilot.posture = robot.mode, robot.posture
    return pilot, robot


def ready(pilot):
    return {"observed_ready": True, "movement_token": pilot.status(touch=False)["movement_token"]}


PREFIX = "/api/loona/v1"


@pytest.fixture
def api(rig, monkeypatch):
    pilot, _ = rig
    app = FastAPI()
    app.include_router(routes.router)
    service = routes.LoonaService(controller=pilot, configuration="configured")
    monkeypatch.setattr(routes.LoonaService, "load", staticmethod(lambda: service))

    monkeypatch.setattr(routes, "ensure_module_mutation_allowed", lambda **_: None)
    origin = "http://127.0.0.1:3300"
    with TestClient(app, base_url=origin, client=("127.0.0.1", 50000)) as client:
        client.headers["origin"] = origin
        yield client


def test_manual_api_has_one_pending_slot_and_stop_preempts_it(rig, monkeypatch, api):
    pilot, robot = rig

    def read_only(**_):
        raise PermissionError

    move = {"direction": "forward", "operator_ready": True}
    path = PREFIX + "/movements"
    assert api.post(path, json=move).status_code == 422
    status = api.get(PREFIX + "/status")
    assert status.headers["cache-control"] == "no-store"
    move["movement_token"] = status.json()["movement_token"]
    assert api.post(path, json={"direction": "forward"}).status_code == 422
    assert api.post(path, json={**move, "ttl_ms": 350}).status_code == 422
    first = api.post(path, json=move)
    assert first.status_code == 202 and first.json()["state"] == "queued"
    assert api.post(path, json=move).status_code == 409
    monkeypatch.setattr(routes, "ensure_module_mutation_allowed", read_only)
    assert api.post(path, json=move).status_code == 403
    stop = PREFIX + "/stop"
    assert (
        api.post(stop, headers={"origin": "http://other.invalid"}).status_code
        == 403
    )
    queued = api.post(stop)
    assert queued.status_code == 202 and queued.json()["state"] == "queued"
    assert api.post(stop).json()["id"] == queued.json()["id"]
    assert api.get(first.headers["location"]).json()["state"] == "cancelled"
    assert robot.writes == []
    pilot.drive_session(robot)
    assert robot.writes == [(0, None)]
    assert api.get(queued.headers["location"]).json()["state"] == "completed"


def test_idle_stop_completed_is_not_drive_confirmation(rig):
    pilot, robot = rig
    pilot.phase = "idle"
    assert pilot.submit("stop", {})["state"] == "completed"
    assert pilot.drive_state == "unknown"
    assert robot.writes == []


@pytest.mark.parametrize(
    ("action", "seconds"),
    [
        ("forward-stop", 0.3),
        ("backward-stop", 0.3),
        ("turn-stop", 0.702),
        ("opposite-turn-stop", 0.816),
    ],
)
def test_pilot_stops_on_its_own_loop_deadline(rig, action, seconds):
    pilot, robot = rig
    move = pilot.submit(action, ready(pilot))
    pilot.drive_session(robot)
    assert robot.writes[0][1] is not None
    assert robot.writes[-1] == (pytest.approx(seconds), None)
    assert pilot.operation(move["id"])["state"] == "completed"
    assert pilot.drive_state == "stop_sent"


def test_stop_during_turn_discards_remaining_samples(rig):
    pilot, robot = rig
    move = pilot.submit("turn-stop", ready(pilot))

    def interrupt():
        robot.on_poll = None
        with pytest.raises(ValueError):
            pilot.submit("forward-stop", ready(pilot))
        pilot.submit("stop", {})

    robot.on_poll = interrupt
    pilot.drive_session(robot)
    assert [angle for _, angle in robot.writes] == [36, None]
    assert pilot.operation(move["id"])["state"] == "cancelled"


@pytest.mark.parametrize("event", ["expired", "folded"])
def test_interrupts_cancel_an_active_movement(rig, event):
    pilot, robot = rig
    move = pilot.submit("forward-stop", ready(pilot))

    def interrupt():
        robot.on_poll = None
        if event == "expired":
            pilot.last_seen -= sdk.PANEL_TIMEOUT
        else:
            robot.posture = 40000

    robot.on_poll = interrupt
    pilot.drive_session(robot)
    assert [angle for _, angle in robot.writes] == [270, None]
    assert pilot.operation(move["id"])["state"] == "cancelled"


def test_session_expiry_drops_queued_motion(rig):
    pilot, robot = rig
    move = pilot.submit("forward-stop", ready(pilot))
    robot.now = sdk.PANEL_TIMEOUT + 1
    pilot.drive_session(robot)
    assert pilot.operation(move["id"])["state"] == "cancelled"
    assert not pilot.refresh_session("offline")
    assert not robot.writes


@pytest.mark.parametrize("delay", [0.35, 35])
def test_refresh_does_not_extend_queued_motion(rig, delay):
    pilot, robot = rig
    move = pilot.submit("forward-stop", ready(pilot))
    for tick in range(1, 8):
        robot.now = delay * tick / 7
        assert pilot.refresh_session("offline")
    robot.now = delay

    def finish():
        robot.now += sdk.PANEL_TIMEOUT + 1

    robot.on_poll = finish
    pilot.drive_session(robot)
    assert not robot.writes
    assert pilot.operation(move["id"])["state"] == "cancelled"


@pytest.mark.parametrize("why", ["expired", "session", "missing", "stop", "used"])
def test_stale_intent_cannot_be_submitted(rig, why):
    pilot, robot = rig
    intent = ready(pilot)
    other = ready(pilot)
    if why == "expired":
        robot.now += sdk.MOVEMENT_TOKEN_SECONDS
    elif why == "session":
        pilot.session_operation = "new"
    elif why == "missing":
        intent.pop("movement_token")
    else:
        if why == "stop":
            pilot.submit("stop", {})
        else:
            pilot.submit("forward-stop", intent)

        def repeat():
            if robot.writes[-1][1] is None:
                assert not pilot.status(touch=False)["busy"]
                for body in (intent, other):
                    with pytest.raises(ValueError, match="zgody"):
                        pilot.submit("forward-stop", body)
                assert ready(pilot)["movement_token"]
                robot.on_poll = None

        robot.on_poll = repeat
        pilot.drive_session(robot)
        assert [angle for _, angle in robot.writes] == ([None] if why == "stop" else [270, None])
        return
    with pytest.raises(ValueError, match="zgody"):
        pilot.submit("forward-stop", intent)
    assert not robot.writes


@pytest.mark.parametrize("interrupt", [None, "stop", "close"])
def test_watchdog_stops_while_receive_is_still_blocked(rig, interrupt):
    pilot, robot = rig
    action = "turn-stop" if interrupt else "forward-stop"
    move = pilot.submit(action, ready(pilot))
    stopped = Event()
    write = robot.steer

    def record(angle=None, **kwargs):
        write(angle, **kwargs)
        if angle is None:
            stopped.set()

    def stall():
        if interrupt:
            pilot.submit(interrupt, {})
        assert stopped.wait(1.5), "STOP missing while receive is blocked"
        assert pilot.status(touch=False)["movement_token"] is None
        assert pilot.drive_state == "stop_sent"
        # Let the session loop consume the watchdog result before idle expiry.
        def finish():
            robot.on_poll = None

        robot.on_poll = finish

    robot.steer = record
    robot.on_poll = stall
    pilot.drive_session(robot)
    assert [angle for _, angle in robot.writes] == [36 if interrupt else 270, None]
    assert pilot.operation(move["id"])["state"] == ("cancelled" if interrupt else "completed")


def test_expiry_between_dequeue_and_first_turn_sample_sends_only_zero(rig, monkeypatch):
    pilot, robot = rig
    start = pilot._start_pulse

    def delayed(*args):
        deadline = start(*args)
        robot.now += sdk.MOVEMENT_QUEUE_SECONDS
        return deadline

    monkeypatch.setattr(pilot, "_start_pulse", delayed)
    move = pilot.submit("turn-stop", ready(pilot))
    pilot.drive_session(robot)
    assert robot.writes == [(sdk.MOVEMENT_QUEUE_SECONDS, None)]
    assert pilot.operation(move["id"])["state"] == "cancelled"


def test_failed_watchdog_stop_blocks_new_intents(rig):
    pilot, robot = rig
    move = pilot.submit("turn-stop", ready(pilot))
    attempted = Event()
    write = robot.steer

    def fail_stop(angle=None, **kwargs):
        write(angle, **kwargs)
        if angle is None:
            attempted.set()
            raise OSError("STOP failed")

    def stall():
        pilot.submit("stop", {})
        assert attempted.wait(1.5)
        status = pilot.status(touch=False)
        assert status["drive_state"] == "unknown"
        assert status["movement_token"] is None
        assert pilot.operation(move["id"])["state"] == "failed"

    robot.steer = fail_stop
    robot.on_poll = stall
    with pytest.raises(OSError, match="STOP failed"):
        pilot.drive_session(robot)
    assert [angle for _, angle in robot.writes] == [36, None]
    assert ready(pilot)["movement_token"] is None


@pytest.mark.parametrize("failure", ["receive", "stop"])
def test_io_error_does_not_repeat_motion_or_confirm_stop(rig, failure):
    pilot, robot = rig
    move = pilot.submit("forward-stop", ready(pilot))

    def disconnect():
        raise OSError("offline link loss")

    if failure == "receive":
        robot.on_poll = disconnect
    else:
        write = robot.steer

        def fail_stop(angle=None):
            write(angle)
            if angle is None:
                disconnect()

        robot.steer = fail_stop
    with pytest.raises(OSError, match="offline link loss"):
        pilot.drive_session(robot)
    assert [angle for _, angle in robot.writes] == [270, None]
    assert pilot.operation(move["id"])["state"] == "failed"
    assert pilot.drive_state == "unknown"


@pytest.fixture(scope="module")
def xr_traces():
    result = subprocess.run(
        ["node", "tests/web/fault-matrix.mjs", "--json"],
        cwd=Path(__file__).resolve().parents[1],
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def with_token(api, event):
    token = api.get(PREFIX + "/status").json()["movement_token"]
    assert token
    return {**event["body"], "movement_token": token}


@pytest.mark.parametrize(
    "case",
    [
        "brake", "button", "release", "left", "right", "disconnected", "frozen",
        "suspended", "lostReply", "hungReply", "brakeDuringMove",
    ],
)
def test_xr_fault_and_deliberate_rearm(xr_traces, case, api, rig):
    pilot, robot = rig
    events = xr_traces[case]
    first = events[0]["at"]
    pending = deque(events)
    operations = []
    stop_offsets = []

    def deliver():
        if not pending:
            robot.on_poll = None
            return
        event = pending[0]
        if (event["at"] - first) / 1000 > robot.now + 1e-9:
            return
        pending.popleft()
        if event["path"] == "/stop":
            stop_offsets.append(len(robot.writes))
        body = with_token(api, event) if "body" in event else None
        response = api.post(PREFIX + event["path"], json=body)
        assert response.status_code == 202, response.text
        operations.append(response.json()["id"])

    deliver()
    robot.on_poll = deliver
    pilot.drive_session(robot)
    assert not pending
    states = [pilot.operation(key)["state"] for key in operations]
    # The forward pulse can finish independently before a delayed STOP arrives.
    late = events[1]["at"] - first > sdk.PULSE_SECONDS * 1000
    assert states == ["completed" if late else "cancelled", "completed", "cancelled", "completed"]
    angles = [angle for _, angle in robot.writes]
    assert angles[:2] == [270, None]
    assert robot.writes[1][0] <= sdk.PULSE_SECONDS
    turn = angles.index(36)
    assert all(angle is None for angle in angles[2:turn])
    assert robot.writes[turn][0] >= (events[2]["at"] - first) / 1000 - 1e-9
    # The last pre-STOP sample depends on the pilot polling phase.
    samples = angles[turn:stop_offsets[1]]
    assert samples and samples == [36, 30, 22][:len(samples)]
    assert angles[stop_offsets[1]:] == [None]
    assert angles[stop_offsets[0]:turn] == [None]
    assert pilot.drive_state == "stop_sent"


@pytest.mark.parametrize("fault", ["stop_first", "lost_202", "expired", "queued_stop"])
def test_xr_delivery_faults_do_not_replay(xr_traces, fault, api, rig):
    pilot, robot = rig
    move, stop, *_ = xr_traces["brake"]
    body = with_token(api, move)

    def send():
        return api.post(PREFIX + move["path"], json=body).status_code

    if fault == "expired":
        robot.now += sdk.MOVEMENT_TOKEN_SECONDS
        assert send() == 409
        assert not robot.writes
        return
    if fault != "stop_first":
        assert send() == 202
    if fault != "lost_202":
        assert api.post(PREFIX + stop["path"]).status_code == 202

    def retry_after_stop():
        if robot.writes[-1][1] is None:
            # Even with an idle pilot the exact original payload cannot run again.
            assert pilot.status(touch=False)["busy"] is False
            assert send() == 409
            robot.on_poll = None

    robot.on_poll = retry_after_stop
    pilot.drive_session(robot)
    expected = [270, None] if fault == "lost_202" else [None]
    assert [angle for _, angle in robot.writes] == expected


@pytest.fixture
def stream(rig, monkeypatch, api):
    from venom_module_loona import teleop
    from venom_module_loona.reservation import LoonaReservation

    pilot, robot = rig
    monkeypatch.setattr(teleop, "monotonic", lambda: robot.now)
    monkeypatch.setattr(LoonaReservation, "status", lambda *_: routes.ReservationState(phase="reserved", generation=3))
    pilot.drive_state = "stop_sent"
    pilot.media = SimpleNamespace(client_id="a"*36, phase="connected", status=lambda: {})
    pilot.readings = {"battery": 80, "battery_sample_at": 0}
    pilot.readings_at = 0

    def send(token="", frame=1, intent="neutral", **kwargs):
        return api.post(PREFIX + "/teleop", json={
            "media": "a"*36, "token": token, "operator_ready": True,
            "intent": intent, "frame": frame, **kwargs,
        })
    return send


def test_head_reports_busy_until_pose_can_be_queued(rig, stream):
    pilot, _ = rig
    token = stream().json()["token"]
    token = stream(token, head=450).json()["token"]
    reply = stream(token, head=500).json()
    assert reply["head_pending"] is True
    assert pilot.pending["position"] == 450
    pilot.pending = None
    accepted = stream(reply["token"], head=500).json()
    assert not accepted.get("head_pending")
    assert pilot.pending["position"] == 500


def test_live_head_and_stale_sample(rig, stream):
    pilot, _ = rig
    assert stream(intent="move", direction="forward", speed=8).status_code == 409
    assert stream(operator_ready=1).status_code == 422
    assert stream(operator_ready=False).status_code == 409
    token = stream().json()["token"]
    assert stream(token, head=551).status_code == 422
    assert stream(token, head=500).status_code == 200
    assert pilot.pending["action"] == "pose" and pilot.pending["position"] == 500
    assert stream(token).status_code == 409
    assert pilot.pending["action"] == "stop"


@pytest.mark.parametrize("reason", ["camera", "battery", "stale", "replay", "frame", "stop"])
def test_live_refuses_unsafe_input(rig, stream, reason):
    pilot, robot = rig
    token = stream().json()["token"]
    if reason == "battery":
        pilot.readings["battery"] = 19
    if reason == "camera":
        pilot.media.phase = "closing"
    if reason == "stale":
        robot.now = .36
    if reason == "replay":
        assert stream(token, 2).is_success
    if reason == "frame":
        robot.now = .301
    if reason == "stop":
        pilot.submit("stop", {})
    assert stream(token, 1, "move", direction="left", speed=30).status_code == 409
    assert pilot.pending["action"] == "stop"
    assert not robot.writes


@pytest.mark.parametrize("reason", ["brake", "loss", "camera", "change", "limit"])
def test_live_speed_and_independent_stop(rig, stream, reason):
    pilot, robot = rig
    token = stream().json()["token"]
    stopped = Event()
    robot.steer = lambda angle=None, **kw: stopped.set() if angle is None else pytest.fail("unexpected write")
    token = stream(token, 2, "move", direction="forward", speed=8).json()["token"]
    command, pilot.pending, pilot.moving = pilot.pending, None, True
    steps = deque()
    assert pilot._start_pulse(robot, command, steps) == 2
    assert steps.popleft() == (0, 8, 270)
    robot.now = .08
    token = stream(token, 3, "move", direction="forward", speed=24).json()["token"]
    assert steps.popleft() == (.08, 24, 270)
    if reason == "brake":
        pilot.submit("stop", {})
    elif reason == "camera":
        pilot.media.phase = "disconnected"
    elif reason == "change":
        assert stream(token, 4, "move", direction="backward", speed=8).status_code == 409
    elif reason == "limit":
        for i in range(2, 20):
            robot.now = i / 10
            token = stream(token, 4+i, "move", direction="forward", speed=8).json()["token"]
            steps.popleft()
        robot.now = 2
    else:
        robot.now = .36
    assert stopped.wait(.5)
    assert pilot.control is None and pilot.drive_state == "stop_sent"
    assert stream(token, 30, "move", direction="forward", speed=8).status_code == 409


@pytest.mark.parametrize("direction,angles", [("forward", [225, 270, 315]), ("backward", [135, 90, 45])])
def test_steer_without_releasing_throttle(rig, stream, direction, angles):
    pilot, robot = rig
    token = stream().json()["token"]
    steps = deque()
    for i, steer in enumerate((-100, 0, 100)):
        robot.now = i * .08
        token = stream(token, i + 2, "move", direction=direction, speed=12, steer=steer).json()["token"]
        if not i:
            command, pilot.pending, pilot.moving = pilot.pending, None, True
            assert pilot._start_pulse(robot, command, steps) == 2
        assert steps.popleft() == (robot.now, 12, angles[i])
    pilot.submit("stop", {})


def test_no_arc_on_pivot_or_neutral(rig, stream):
    pilot, _ = rig
    assert stream(steer=1).status_code == 409
    assert stream(steer=101).status_code == 422
    token = stream().json()["token"]
    assert stream(token, 2, "move", direction="right", speed=8, steer=12).status_code == 409
    pilot.readings["battery"] = 11
    assert stream().json()["detail"] == "TELEOP_LOW_BATTERY"


def test_continuous_control_through_sdk_loop(rig, stream, api):
    pilot, robot = rig
    robot.battery, robot.battery_at = 80, 0
    pilot.media.process_messages = lambda _: None
    samples = []
    poses = []
    robot.drive = lambda **pose: poses.append((pose["speed"], pose["left_waist"]))
    robot.steer = lambda angle=None, speed=40: samples.append((angle, speed if angle else 0))
    token = stream().json()["token"]
    token = stream(token, 2, head=450).json()["token"]

    def advance():
        nonlocal token
        if robot.polls in (1, 2, 3):
            token = stream(token, robot.polls + 2, "move", direction="forward", speed=robot.polls * 8).json()["token"]
        elif robot.polls == 4:
            assert api.post(PREFIX + "/stop").status_code == 202
        elif robot.polls == 5:
            pilot.media = None
            pilot.submit("close", {})

    robot.on_poll = advance
    pilot.drive_session(robot)
    assert poses == [(0, 450)]
    assert samples[:3] == [(270, 8), (270, 16), (270, 24)]
    assert samples[3:] and all(sample == (None, 0) for sample in samples[3:])
    assert pilot.control is None
