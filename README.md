# Venom XR 0.4.0

[Wersja polska](README_PL.md)

Venom XR brings Meta Quest 3, Touch controllers and a desktop WebXR emulator into [Venom](https://github.com/mpieniak01/Venom). Use the same [XR panel](http://localhost:3300/xr) for a virtual training course, camera diagnostics and physical control of Loona.

**Start with [offline training](http://localhost:3300/xr?training=1)** to practice without connecting to a robot. The physical control buttons enable real wheel and head movement for the current session.

## Set up the module

- Install this repository under `modules/venom-module-xr` alongside [Venom Loona 0.4.0](https://github.com/mpieniak01/venom-module-loona). XR reuses its WebRTC client. Physical control requires [Loona-Robot 0.3.0](https://github.com/mpieniak01/Loona-Robot) and a Venom host with XR telemetry and supervision routes. Older camera clients may display video without drive controls.
- Append `manifest:/absolute/path/to/venom/modules/venom-module-xr/module.json` to the host’s existing `API_OPTIONAL_MODULES`. Set `NEXT_PUBLIC_FEATURE_XR=true`, regenerate optional module navigation and restart the frontend. Reload the API after updating packages.
- Open **Venom XR** in the devices menu. WebXR requires trusted HTTPS or localhost. The tab uses the host server. The optional `GET /api/xr/v1/status` endpoint reports module status without discovering devices.

## Practice on a PC or Quest

On a PC, launch the Quest 3 emulator. The left controller is green and the right is blue. Hold Shift to reduce stick, trigger and grip inputs to 50%. Try **U + W + →** to exercise both sticks and the throttle together.

On Quest, select **Enter VR** with the front trigger. In a regular browser window, the sticks may scroll the page. The app reads Touch input during a visible immersive WebXR session. Raise the controllers to see their diagrams. Turquoise indicates touch or stick input and yellow indicates a press.

| Action | Quest Touch | PC |
| --- | --- | --- |
| Throttle | Right trigger | U |
| Brake | Left trigger | Q |
| Forward or reverse | Throttle and left stick up or down | U + W or S |
| Steer through an arc | Move the left stick diagonally | Add A or D |
| Pivot in place | Center the left stick, apply throttle and move the right stick sideways | U + ← or → |
| Tilt the camera while stationary or moving | Right stick up or down | ↑ or ↓ |
| Center the camera | Click the right stick | M |
| Stop and exit | B, then X | B, then X or Esc |
| Reset simulation | A | R |
| Diagnostic inputs | Left stick click, grips, Y | C, E/O, Y |

System buttons remain available to the headset. The HUD shows requested speed (0–40), steering direction and the head servo target (300–550, centered at 400). These values are commands, not measured speed or angle. Steering supports arcs up to 45° either way.

## Use the live camera and physical controls

1. Reserve Loona in Venom and close competing camera previews. Open the camera and wait for a live image. The video appears on a flat screen in VR.
2. With the robot in a clear area, choose **Control Loona on PC** or **Control Loona in VR**. Release both triggers and center both sticks. Wait for the ready indication.
3. Use the right trigger for throttle and the left for braking. Changing between forward, reverse and pivot requires an intermediate STOP and a fresh neutral sample accepted by the pilot. If the transition expires, or after braking or losing tracking, release the triggers and center the sticks.
4. Release the throttle, stop and verify that the robot is stationary. Exit with X and close the preview. If video fails to return after sleep, reopen the preview. Check the reservation after a backend restart.

The pilot limits commands to 350 ms and requires video frame progress within 300 ms. Battery charge must be at least 20% with a reading no older than 30 seconds. STOP delivery depends on the driver and connection. See the [control guide and hardware observations](docs/phase-7.md) and [camera recovery notes](docs/camera-reopen.md).

## Read session evidence

Open the [PC monitor](http://localhost:3300/xr?monitor=1) on the same Venom instance. It reads telemetry without taking the camera or pilot reservation. The expanded panel refreshes every 3 seconds and marks a session inactive after 12 seconds without a sample. The headset label uses browser identification. It does not authenticate hardware.

The browser keeps the latest result in local storage. Venom writes UTC logs to `~/.local/state/venom-xr/YYYY-MM-DD.jsonl` until manually removed. Records cover startup, detection changes, five-second samples, visibility and session end. Telemetry excludes video, audio and positions. The separate media client may forward frames to the local backend.

Group records by `id` and take the highest `seq`. Only an `end` event confirms completion. An interrupted connection may leave the last events missing.

| Field | Interpretation |
| --- | --- |
| `emulated` | Built-in emulator session |
| `signal` | Current sample flags for left (1), right (2) and visible video (4) |
| `combined`, `jointSamples` | A fresh frame with both controllers tracked, and the number of such samples |
| `dualStickSamples` | Fresh frames with both tracked sticks deflected together |
| `movingWithVideo` | Combined input and video during simulated movement |
| `frames` | Frame increments between samples at most 250 ms apart |

The scene hides stale video after 1.5 seconds. For the last session, run `node scripts/last-session.mjs` from the XR directory.

## Test without hardware

Use Node 24, Playwright Chromium and the Venom Python environment. Start in the module directory. The course test replays emulated controller input through the pilot and SDK using in-memory transports.

```sh
node --experimental-strip-types --test tests/web/*.test.*
node tests/web/immersive.mjs
../../.venv/bin/python -m pytest -q tests
ENV_FILE=/dev/null PYTHONPATH=../.. ../../.venv/bin/python -m pytest -q -s tests/course_7f.py
cd ../..
.venv/bin/python scripts/check_optional_modules_contracts.py --manifest modules/venom-module-xr/module.json
```

## Engineering notes in Polish

The [Polish guide](README_PL.md) includes the detailed phase history, local WebRTC measurements and WebXR troubleshooting.

- **Device contracts** · [Loona](docs/loona-contract.md) · [Rider-Pi](docs/rider-contract.md)
- **Video and input** · [Quest signal loss](docs/quest-loss.md) · [Timing and camera tests](docs/phase-4c1-5a.md)
- **Safety** · [Pilot audit](docs/safety-5a.md) · [Interlocks](docs/safety-5b.md) · [Fault tests](docs/safety-5c.md)
- **Headset testing** · [Touch and camera](docs/phase-5d.md) · [Self-test](docs/phase-5d1.md) · [Resume latency](docs/phase-5d2.md) · [Telemetry](docs/phase-5d3-5e.md) · [Resilience](docs/phase-5d5-5f.md) · [Readiness](docs/phase-5d6-5g.md)
- **Integration** · [5H](docs/phase-5h.md) · [5I–5J](docs/phase-5i-5j.md) · [5K–5L](docs/phase-5k-5l.md) · [5M–5O](docs/phase-5m-5o.md) · [5P–5R](docs/phase-5p-5r.md)
- **Physical control** · [First movement](docs/phase-6a.md) · [Pilot integration](docs/phase-6b-6e.md) · [Continuous driving and tilt](docs/phase-7.md)
