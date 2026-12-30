# Venom Quest Scan — native PoC

Isolated Unity Android project for identifying the Scene capabilities of Quest
3. The application ID is **pl.venom.xr.scan**. The project generates its own
scene and XR settings and saves local snapshots independently. The operator
can optionally pass a saved map to the separately installed Venom XR launcher
(pl.venom.xr) for authenticated transfer to Vision. The scanner itself needs
no network credentials.

## Toolchain and build

The prototype uses the following direct package versions:

- Unity 6000.6.0f1, Meta XR Core SDK 205.0.0, XR Management 4.6.1 and Unity OpenXR
  1.17.0; Meta Core exposes Scene anchors and mesh components without MRUK.
- Android IL2CPP ARM64, minimum API 32, target API 34, Vulkan.
- On the tested Windows host: Unity Android module, Temurin JDK 17.0.18+8,
  NDK r27c (27.2.12479018), Android SDK platform 34, Gradle 9.1.0.
- Meta SDK packages are resolved through Unity Package Manager under the
  [Oculus SDK License](https://developer.oculus.com/licenses/oculussdk/).
  The project includes its own C# and Android bridge sources.

Copy the quest-scanner directory to a local Windows directory (outside the
existing Unity projects), then invoke PowerShell there:

    .\build.ps1

The script stages a clean temporary Windows project, runs Unity batch mode
with the Android build target, and returns the SHA-256 and path of the
development APK if the build succeeds. It preserves the build log and staging
directory. The Editor generates the Unity scene/settings and the fixture as
part of the build. Use a licensed Unity Editor with Android Build Support and
the bundled SDK/NDK/JDK. Direct package versions are pinned; UPM's transitive
lock is generated on a successful first import.

Build-related observations on the development host, 2026-12-29:

| Check | Result |
| --- | --- |
| Unity binary / Android module / package API availability | Present, versions above |
| Unity batch import/build (with and without -nographics) | BLOCKED, both exit 198 before project import, com.unity.editor.headless entitlement absent |
| C#9 compile using bundled Roslyn, referencing local SDK 205/OpenXR 1.17 compiled assemblies | PASS for Editor and Android conditional paths |
| Synthetic fixture executed under bundled Mono, using actual Unity Vector3 | PASS |
| Vision MapDocument validation of generated fixture | PASS, pending right/up/back, polygon and indexed mesh |
| APK size, signing certificate, manifest, Android launch, headset performance | Untested; APK unavailable |

Do not treat the standalone compiler test as a Unity build. Once the Editor
license is active, use build.ps1 and inspect the generated APK before
installation. Record size/build hash, manifest package and privileges, ABI,
and signing certificate. The prototype requests Unity's development signing;
a successful APK must be inspected to confirm this. Use only a stable matching
development key for updates to this PoC.

### Independently repeatable fixture check

If the exact package versions have already been compiled in an independently
licensed Unity project, run the supplementary check from the local Windows
copy:

    .\verify-compile.ps1 -SdkAssemblies 'D:\path\to\UnityProject\Library\ScriptAssemblies'

The check compiles all PoC code against the existing assemblies and runs the
geometry fixture outside the Editor. It prints a temporary fixture JSON path.
It checks finite coordinates, distinct vertices, bounded face indices, invalid
triangle rejection, semantic label validation, coordinate conversion and mesh
winding. A successful result prints VENOM_FIXTURE_PASS.

From a Vision checkout with its Python dependencies, validate the fixture:

    .venv/bin/python -c 'from pathlib import Path; from venom_module_vision.spatial_map import MapDocument; m=MapDocument.model_validate_json(Path("/path/to/fixture.json").read_bytes()); print(m.status, m.digest())'

The subsequent 2026-12-30 hardware development run succeeded in building and
launching the native scanner on Quest 3, obtaining Scene geometry and local
pose samples. The launcher handoff and scoped transfer require their own
updated APKs and physical acceptance. This does not qualify geometry accuracy
or relocation across tracking epochs.

## Operator workflow on the headset (when build and test are approved)

1. Verify the APK with Android aapt/apksigner, confirm package pl.venom.xr.scan
   and check that the existing pl.venom.xr package is present. With the
   headset connected and developer mode enabled, install the approved,
   separately signed PoC using adb install PATH_TO_APK.
2. In Vision on the PC create an open scan session with Quest as a geometry
   contribution and generate a Quest transfer token. Keep the session ID and
   token available. From Venom XR choose **Room scanner**. The app library also
   allows launching Venom Quest Scan PoC on its own. Use the controllers and a
   clear, safe stationary area.
3. **Step 1/3 — Room.** Press **A** to start a new scan. Complete Quest Space
   Setup and return to the scanner. It reads the resulting room-layout anchors,
   their tracked planes and meshes, then overlays the geometry. If the system
   scan or reading fails, follow the retry action shown on the controller guide.
4. **Step 2/3 — Check objects.** Walk around and inspect the captured outlines.
   Press **A** to refresh the scene, or **B** twice to repeat Quest Space Setup.
   The system supplies the room and recognized object geometry together.
5. **Step 3/3 — Save map.** Press **X** to finish the scan and write one pending
   MapDocument snapshot and a diagnostic 6DoF pose CSV to the app's local data
   directory. Copy `quest-<snapshot>.json` and `quest-hardware-<run>.csv` from
   `/sdcard/Android/data/pl.venom.xr.scan/files/` using adb pull if available.
   The CSV samples head position and rotation at 2 Hz during the active app
   scan, records invalid samples and separates tracking epochs. It uses Unity's
   local coordinate convention and serves as diagnostic data alongside the map.
   No images or anchor UUIDs are saved.
6. Press **B** after saving to pass the exact map to the Venom XR pairing
   activity. Enter the Vision session ID and current Quest token, then select
   **Send saved map**. The scanner grants a temporary read-only content URI
   for the single JSON file. The receiving launcher uses its existing trusted
   HTTPS origin and the token-scoped chunk/commit protocol. SHA-256 receipts
   are checked against the exact saved bytes; retry repeats the original
   chunk hashes. The local pose CSV remains available separately. The PC
   operator reviews the received pending map and completes the session.
   Return from the pairing activity to the scanner to start a new scan with A,
   or choose Venom XR menu to return directly to the launcher.
7. Press **Y** to request headset camera permission. Press again to inspect
   the number of camera IDs visible to Android Camera2 and whether the optional
   XR_META_environment_depth extension was enabled in the OpenXR session.
   These probes establish only runtime extension/permission/ID visibility.
   The PoC does not acquire camera frames or depth buffers.
8. To roll back, first retain any required local evidence, then uninstall
   pl.venom.xr.scan only. This removes its local data; check pl.venom.xr
   still starts separately.

## Geometry and limitations

A snapshot uses one Unity tracking-space epoch and a fresh local frame ID.
Only valid tracked anchor poses are consumed; recenter, app pause, tracking
loss or tracking-space transform change invalidates the snapshot and overlay.
There is no anchor persistence or re-localization across runs yet. The local
output uses metres, reflects Unity Z, and reverses triangle order to create a
right-handed right/up/back frame. The source observation timestamp is the
operator read time; scene creation time remains null. Geometry is bounded to
128 layers, 100,000 vertices and 100,000 mesh triangles per snapshot. The
overlay samples mesh edges. Unknown classifications remain unset. Results
are partial and pending; no collision or navigation claims are made.

## Physical qualification gate B3

The native Scene workflow is functionally demonstrated on Quest 3. Metric
qualification and relocalization are still pending. The launcher handoff
requires its own B4 test with both rebuilt APKs and a live Vision session:
open the scanner from the launcher, deny/retry Scene permission, complete
system setup, save, send to a correctly paired session, verify the pending
map on PC and exercise a wrong/expired token, interrupted transfer, return
and repeat after relocalization. Point annotations are still separate from
the native geometry handoff. No qualified depth or RGB with pose is included.

A follow-up B3 test requires:

- Confirm actual Quest 3 model/Horizon OS version, sideload, coexistence with
  the launcher, permissions including denial/retry, and the correctness of
  passthrough and Scene overlay against measured control points.
- Test Scene meshes and boundaries in empty/populated rooms, relocalization
  and pose loss/recovery, repeat scans, and observe memory/CPU/GPU/fps,
  temperature, battery drain and stability across a sustained session.
- Negotiate and sample actual depth and camera data with documented APIs.
  Record timestamp domains, camera formats/intrinsics/extrinsics, depth
  units/range/calibration, and simultaneous acquisition stability. Extension
  visibility and permission alone cannot qualify either data path.
- Record evidence and decide GO / FAIL per modality before treating
  native measurements as qualified in spatial fusion. An unavailable
  modality stays BLOCKED with the specific cause. The updated handoff has
  not yet been exercised on physical hardware.
