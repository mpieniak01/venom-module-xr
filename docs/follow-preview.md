# Deferred work · gesture and object following (14B)

The current XR release only highlights a selected object. Use the right Touch to point, Y on the left to select or clear and B to stop manual driving. The offline prototype is disconnected from the HUD and drive.

## Next phase

- Choose a target by pointing at an object or by a deliberate user gesture. Distinguish intentional gestures from incidental movement. Show the proposed target and provide cancellation.
- Keep identity scoped to the current camera and session. On ambiguous identity, occlusion, stale imagery or manual override, stop automatic following. Require a new selection after losing the target.
- Validate on recordings with varied lighting, distance and perspective, including two people crossing and false gestures. Test the controller in simulation before considering physical actuation.

## Offline prototype

The preview accepts a single detection with the selected ID and label from the current stream. It stops on ambiguous or missing matches, confidence below 0.60, clipped targets, expired results (500 ms), invalid range or poor visibility. Low light is usable only above a median luminance of 8. The HUD owns selection lifetime and must clear it when switching streams.

When the target center is more than 6% of the frame width from the optical axis, the arrow suggests a turn capped at 20%. Once aligned, forward demand falls as the target approaches and never exceeds 15%. The preview aims for 1.2 m when range exists. With a monocular image, it uses the larger of the two relative box dimensions and aims for 32% of that frame dimension. This heuristic cannot measure obstacle clearance. The preview never suggests reverse.

`simulateFollow` computes virtual speed and signed turn percentages for `followPreview`, which returns a display string. Neither function has access to robot controls. The closed-loop test projects the target into a virtual camera again every 100 ms as the observer moves. It checks convergence from both sides and a sustained stop between 1.2 and 1.3 m. Physical following would require separate checks for obstacles, available stopping distance and the device's actual motion envelope.

Run `node --experimental-strip-types --test tests/web/follow-preview.test.mjs` from the XR repository for the offline tests.
