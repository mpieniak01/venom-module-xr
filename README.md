# Venom XR 0.4.0

[Wersja polska](README_PL.md)

**[Start Venom XR from the Quest library](docs/quest.md)** over Wi-Fi. Open **Library → Unknown sources → Venom XR** and select Rider-Pi or Loona. The launcher uses Quest Browser for immersive WebXR. Keep Venom running on the PC.

Venom XR brings Meta Quest 3, Touch controllers and a desktop WebXR emulator into [Venom](https://github.com/mpieniak01/Venom). Use the same [XR panel](http://localhost:3300/xr) for a virtual training course, camera diagnostics and physical control of Rider-Pi and Loona.

**Robot fizyczny** (physical robot) is selected by default. Choose a robot to open its control panel with live video, then release all controls and wait for **Gotowy** (ready). The separate USB keyboard relay still uses Space. Opening the panel or preview sends no drive commands. Choose **Symulacja** for training and DemoPi.

**Driving with Touch or the PC keyboard.** Once ready, apply throttle and choose a direction in either order. The robot drives when both inputs are active. Forward or reverse takes priority over a pivot. If you hold the right stick sideways with throttle applied, releasing the left stick starts the pivot. You can change direction while holding the throttle, or release it to stop and apply it again with the stick still deflected. After braking, pressing **B** or losing control, release all buttons and triggers and center both sticks. Wait for **Gotowy** before driving again. If control ended, start a new session.

On PC, choose **robota bezpośrednio** before opening a physical session if you can see the robot throughout the drive. After the first live frame, a frozen image is hidden and the panel shows **Brak obrazu**. Current input and the control link remain mandatory. The default camera view and Quest require fresh video. The selection resets when you exit.

**Start with [offline training](http://localhost:3300/xr?training=1)** to practice without connecting to a robot. The physical control buttons enable real wheel and head movement for the current session.

## Set up the module

- Install this repository under `modules/venom-module-xr` alongside [Venom Loona 0.4.0](https://github.com/mpieniak01/venom-module-loona). XR reuses its WebRTC client. Physical control requires [Loona-Robot 0.3.0](https://github.com/mpieniak01/Loona-Robot) and a Venom host with XR telemetry and supervision routes. Older camera clients may display video without drive controls.
- Append `manifest:/absolute/path/to/venom/modules/venom-module-xr/module.json` to the host’s existing `API_OPTIONAL_MODULES`. Set `NEXT_PUBLIC_FEATURE_XR=true`, regenerate optional module navigation and restart the frontend. Reload the API after updating packages.
- Open **Venom XR** in the devices menu. WebXR requires trusted HTTPS or localhost. The tab uses the host server. The optional `GET /api/xr/v1/status` endpoint reports module status without discovering devices.

## Choose the input in the XR tab

On Quest, open **/xr** in Quest Browser. **Okno przeglądarki · VR wyłączone** means the sticks still belong to the browser. After wake, the page checks WebXR again. Use **Sprawdź WebXR ponownie** if needed. When immersive VR is unavailable on Quest, the panel keeps physical controls disabled.

* **Robot fizyczny → Rider-Pi · wejdź do VR** starts immersive WebXR and the Rider preview.
* **Robot fizyczny → Loona · panel sterowania** connects to the pilot and video. It requests a free pilot once and leaves existing reservations intact. When video is ready, select **Steruj Looną w VR**. Closing the preview leaves the pilot reserved.
* **Symulacja** keeps motion virtual. Desktop tools and the separate USB keyboard relay are independent of Touch. On the [monitor](http://localhost:3300/xr?monitor=1), check the source, both controllers, frame counters and command acknowledgements. Command acknowledgements alone do not prove physical travel.

In VR, check **X/Y · OK** on the left and **A/B · OK** on the right. At entry, release both triggers and center both sticks until **Gotowy** appears. B stops and X exits. Close the Loona preview to return to the robot picker.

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

## Rider-Pi on a physical Quest

Select the physical device in Rider. In the Quest browser open **/xr?rider=live** (native WebXR only, no test modes) and choose **Rider-Pi · wejdź do VR**. Preview starts with the drive disarmed. Have an observer ready to stop the robot on a clear, level floor, away from edges, with cables secured. With live video and both controllers tracked, release all controls and wait for **Gotowy**. Press the right trigger and move the stick in either order. Keep both inputs active while the Pi confirms the first command.

The right trigger controls throttle. Use the left stick for forward, reverse and arcs, or center it and use the right stick for turns in place. The left trigger brakes. You can keep the throttle pressed between maneuvers. After braking, release both triggers and center both sticks. **B** stops and disarms, **X** exits. After **B**, start a new session to drive again. Input is capped at 25%. Check the [panel ID and Pi acknowledgements](docs/rider-contract.md) alongside the observer’s report. The first driving gesture of each session requests control of the Pi.

To check whether the connected headset is awake, set `ADB` and `ANDROID_SERIAL` on the Venom host and run `python scripts/quest_usb_watch.py --seconds 1800` from the XR repository. The [PC monitor](http://localhost:3300/xr?monitor=1) shows USB power and headset wear separately from browser focus and WebXR. The reader sends no input. Its last sample expires after eight seconds. If the monitor reports Quest Link, return to Meta Quest Browser on the headset and enter VR there. A visible tab alone does not establish a session.

### Manual USB keyboard on Quest 3

Use a clear, level area and keep a local observer able to stop the robot. Close other pilot sessions first. On Windows with Node 22.18+, Python 3 with Tk and Android platform tools, use ADB reverse for port 3300 and open one Quest tab at `http://127.0.0.1:3300/xr?rider=live`. From this module run `node scripts/quest_keys.mjs SERIAL` with the connected headset serial. Add `--preview` for a neutral camera check.

Start preview in the desktop window. When prompted, hold Space for one second and release. After **Gotowy**, tap one arrow at a time for forward, reverse or pivot. Release and wait for standstill after each tap. A press produces at most 350 ms of input at 11.25% of full scale. These limits apply to input, not stopping distance. B, Esc, loss of desktop focus or USB sample timeout ends control. Headset sleep requires a new session. The monitor labels virtual input as `usbKeys`. Use the session ID and Pi acknowledgements alongside independent motion observation.

## Rider-Pi in the Quest emulator

For a real camera on a desktop, select the physical Rider-Pi in the Rider panel. In **/xr** choose **Rider-Pi · panel sterowania**. Preview leaves the drive disarmed. Use a clear, level floor with a safe cable path and a way to stop the robot. Release the keys and wait for **Gotowy**. Combine **U** with **W/S** in either order to drive. Add **A/D** to steer or use **U** with **←/→** to turn in place. **Q** brakes, **B** stops and disarms, **Esc** exits. Keep **U** held to change direction. After braking, release all keys. After **B**, release all keys and start a new session. The 25% limit applies to input axes. Pi owns the calibrated speeds and stopping ramp. Acknowledgements confirm commands, while an observer verifies physical movement.


The **Rider-Pi** profile in offline training uses local command examples. For an end-to-end simulation, use an isolated Venom instance with the updated Rider module and its built-in demo selected. Close other previews, leave the simulator disarmed, open **/xr** and select **Symulacja → Rider-Pi · DemoPi**. This mode uses the Rider API, a synthetic camera and simulated manual control. It never selects a device or opens a physical transport. Keep the sticks centered and release the triggers until ready.

Use the same throttle, brake, arcs and pivot controls as above. Vertical right-stick input has no camera function on Rider. The HUD shows requested axes as percentages. **B** stops and disarms the simulator. Exit and start a new session to drive again.

From the XR checkout in a Venom workspace with the Rider module, Python virtual environment and Chromium installed, run `node tests/web/rider-quest.mjs`. It starts a temporary loopback DemoPi fixture and closes it after testing. See the [Rider contract and hardware checklist](docs/rider-contract.md).

## Use the live camera and physical controls

1. Reserve Loona in Venom and close competing camera previews. Open the camera and wait for a live image. The video appears on a flat screen in VR.
2. With the robot in a clear area, choose **Control Loona on PC** or **Control Loona in VR**. Release both triggers and center both sticks. Wait for the ready indication.
3. Use the right trigger for throttle and the left for braking. You can hold the throttle when switching between forward, reverse and pivot. XR sends the intermediate STOP and waits for the pilot to accept a neutral command. If the transition times out, or after braking, pressing **B** or losing tracking, release all controls and center both sticks.
4. Release the throttle, stop and verify that the robot is stationary. Exit with X and close the preview. If video fails to return after sleep, reopen the preview. Check the reservation after a backend restart.

The pilot limits commands to 350 ms. Camera view also requires video frame progress within 300 ms. Direct observation on PC still requires the same active pilot and camera session. Battery charge must be at least 20% with a reading no older than 30 seconds. STOP delivery depends on the driver and connection. See the [control guide and hardware observations](docs/phase-7.md) and [camera recovery notes](docs/camera-reopen.md).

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
