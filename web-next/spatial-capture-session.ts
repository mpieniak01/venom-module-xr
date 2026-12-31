import * as THREE from "three";
import { captureScene, captureControls, sceneLayers, hasSceneDetection, sceneDetectionCounts, CaptureError, type SceneCapture, type SceneLayer } from "./spatial-capture";
import { ScenePreview, type SurfaceAnnotation } from "./spatial-scene-preview";
import { poseProgress, type Progress } from "./spatial-scan-transfer";
import { captureMessage, type CaptureStage, type SpatialCaptureLabels } from "./spatial-capture-labels";
import { drawScanPad } from "./touch-shape";
import { scanActions, scanStep, type ScanGuide } from "./scan-guide";

export function startFailure(error: unknown): CaptureStage {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "permission";
    if (error.name === "NotSupportedError") return "unavailable";
  }
  return "error";
}

type RoomSession = XRSession & { initiateRoomCapture?: () => Promise<void> };

export type CaptureDiagnostics = ReturnType<typeof sceneDetectionCounts> & {
  tracking: "tracked" | "lost" | "unknown";
  accepted: number;
};

export async function collectQuestScene(
  session: XRSession,
  signal: AbortSignal,
  onStage: (stage: CaptureStage, detail?: number) => void,
  labels: SpatialCaptureLabels,
  guide: ScanGuide,
  report?: (progress: Progress) => void,
  pairingMessage?: () => string,
  onDiagnostics?: (value: CaptureDiagnostics) => void,
): Promise<SceneCapture | null> {
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const preview = new ScenePreview(scene);
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 360;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const hud = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.35), new THREE.MeshBasicMaterial({ map: texture }));
  scene.add(hud);
  const controls = captureControls();
  const sessionId = crypto.randomUUID();
  let active = true;
  let closing = false;
  let result: SceneCapture | null = null;
  let snapshot: SceneCapture | undefined;
  let endPromise: Promise<void> | undefined;
  let currentStage: CaptureStage = "starting";
  let detail: number | undefined;
  let reference: XRReferenceSpace | null = null;
  let firstFrame = Infinity;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let finish: () => void = () => {};
  let paused = false;
  let roomPending = false;
  let roomConfirmed = false;
  let showLabels = true;
  let lastPreview = -Infinity;
  let layers: SceneLayer[] = [];
  let fresh = false;
  let tracking = false;
  let limited = false;
  let pendingPoint: XRInputSource | undefined;
  const annotations: SurfaceAnnotation[] = [];
  const previousButtons = new Map<XRInputSource, boolean[]>();
  let lastHud = "";
  let lastReport = -Infinity;

  function drawHud() {
    if (!context) return;
    const step = scanStep(currentStage, !!snapshot);
    const { left, right, actions } = scanActions(guide, currentStage, !!snapshot, annotations.length, limited);
    const message = currentStage === "ready" || currentStage === "captured"
      ? guide.descriptions[step - 1] : currentStage === "tracking" ? guide.tracking : captureMessage(labels, currentStage);
    const pairing = pairingMessage?.() ?? "";
    const signature = [step, message, actions.join("|"), annotations.length, limited, pairing].join("|");
    if (signature === lastHud) return;
    lastHud = signature;
    context.fillStyle = "#071728";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillStyle = "#61f1cf";
    context.font = "bold 40px sans-serif";
    context.fillText(`${guide.step} ${step}/3 · ${guide.steps[step - 1]}`, 30, 53, canvas.width - 60);
    context.fillStyle = "#ebf7ff";
    context.font = "30px sans-serif";
    context.fillText(message, 30, 102, canvas.width - 60);
    if (snapshot) context.fillText(`${guide.points}: ${annotations.length}`, 30, 145);
    for (const [index, action] of actions.entries()) {
      context.fillStyle = index < 2 ? "#61f1cf" : "#ebf7ff";
      context.font = index < 2 ? "bold 30px sans-serif" : "26px sans-serif";
      context.fillText(action, 230 + (index % 2) * 400, 187 + Math.floor(index / 2) * 43, 390);
    }
    if (left.length) { context.save(); context.translate(10, 155); drawScanPad(context, true, left); context.restore(); }
    if (right.length) { context.save(); context.translate(990, 155); drawScanPad(context, false, right); context.restore(); }
    context.fillStyle = "#a5bacd";
    context.font = "22px sans-serif";
    context.fillText(pairing || labels.hudCancel, 230, 330, 750);
    texture.needsUpdate = true;
  }
  function stage(value: CaptureStage, nextDetail?: number) {
    if (value !== currentStage || detail !== nextDetail) onStage(value, nextDetail);
    currentStage = value;
    detail = nextDetail;
    drawHud();
  }
  function cancel(value: CaptureStage) {
    if (closing) return;
    closing = true;
    controls.reset();
    stage(value);
    endPromise = session.end().catch(() => {});
    void endPromise.then(() => finish());
  }
  function select() {
    if (active && !closing && !paused && !roomPending && session.visibilityState === "visible") {
      // A captured snapshot can only finish under current viewer tracking.
      if (snapshot && !tracking) { stage("tracking"); return; }
      if (!snapshot && !fresh) return;
      controls.select();
    }
  }
  function squeeze(event: XRInputSourceEvent) {
    if (!active || closing || paused || roomPending || session.visibilityState !== "visible") return;
    if (snapshot) {
      pendingPoint = event.inputSource;
      return;
    }
    if (currentStage !== "empty" && currentStage !== "setup-confirm" && currentStage !== "setup-failed") return;
    const roomSession = session as RoomSession;
    if (typeof roomSession.initiateRoomCapture !== "function") { stage("setup-unavailable"); return; }
    if (!roomConfirmed) {
      roomConfirmed = true;
      stage("setup-confirm");
      return;
    }
    roomConfirmed = false;
    roomPending = true;
    stage("setup-running");
    // Call directly from the explicit second grip interaction, retaining activation.
    try {
      void roomSession.initiateRoomCapture().then(() => finishRoomSetup(true), () => finishRoomSetup(false));
    } catch { finishRoomSetup(false); }
  }
  function finishRoomSetup(success: boolean) {
    if (closing) return;
    roomPending = false;
    layers = [];
    preview.update([]);
    fresh = false;
    lastPreview = -Infinity;
    firstFrame = Infinity;
    stage(success ? "starting" : "setup-failed");
  }
  function ended() {
    if (!closing) {
      controls.reset();
      stage("cancelled");
    }
    closing = true;
    finish();
  }
  function reset() { cancel("cancelled"); }
  function visibility() {
    if (session.visibilityState !== "visible" && !roomPending) cancel("cancelled");
  }
  function sampleButtons() {
    for (const source of previousButtons.keys()) if (!Array.from(session.inputSources).includes(source)) previousButtons.delete(source);
    for (const source of session.inputSources) {
      if (source.gamepad?.mapping !== "xr-standard") continue;
      const buttons = source.gamepad.buttons.map(button => button.pressed);
      const previous = previousButtons.get(source);
      previousButtons.set(source, buttons);
      if (!previous) continue;
      const pressed = (i: number) => buttons[i] && !previous[i];
      if (source.handedness === "right" && pressed(4)) {
        paused = !paused;
        pendingPoint = undefined;
        if (paused) { controls.cancelPending(); preview.updateHeading(null); stage("paused"); }
        else { lastPreview = -Infinity; stage(snapshot ? "captured" : "ready", snapshot?.layerCount); }
      }
      if (source.handedness === "right" && pressed(5) && !paused && annotations.length) {
        annotations.pop();
        preview.undo();
      }
      if (source.handedness === "left" && pressed(4)) {
        showLabels = !showLabels;
        preview.setLabels(showLabels);
      }
    }
  }
  session.addEventListener("end", ended);
  session.addEventListener("select", select);
  session.addEventListener("squeeze", squeeze);
  session.addEventListener("visibilitychange", visibility);
  signal.addEventListener("abort", reset, { once: true });
  try {
    if (signal.aborted) { cancel("cancelled"); return null; }
    if (!context) throw Error("canvas");
    if (session.enabledFeatures && !session.enabledFeatures.includes("plane-detection")) {
      cancel("unavailable");
      return null;
    }
    await renderer.xr.setSession(session);
    if (closing) return null;
    reference = renderer.xr.getReferenceSpace();
    if (!reference) throw Error("reference");
    const space = reference;
    space.addEventListener("reset", reset);
    await new Promise<void>(resolve => {
      finish = resolve;
      timeout = setTimeout(() => cancel("unavailable"), 10000);
      stage("starting");
      renderer.setAnimationLoop((time, frame) => {
        if (closing || !frame || session.visibilityState !== "visible" || roomPending) return;
        try {
          clearTimeout(timeout);
          firstFrame = Math.min(time, firstFrame);
          if (time - firstFrame > 3000 && !hasSceneDetection(frame)) {
            cancel("unavailable");
            return;
          }
          const pose = frame.getViewerPose(space);
          tracking = !!pose;
          limited = !!pose?.emulatedPosition;
          if (pose) {
            const { position, orientation } = pose.transform;
            hud.position.set(position.x, position.y, position.z);
            hud.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
            hud.translateZ(-1.6);
            hud.translateY(0.36);
          }
          sampleButtons();
          if (!paused) {
            preview.updateHeading(pose ?? null);
            if (!tracking) {
              fresh = false;
              controls.cancelPending();
              preview.setStale(true);
              stage("tracking");
            } else if (!snapshot && time - lastPreview >= 500) {
              lastPreview = time;
              try {
                layers = sceneLayers(frame, space);
                preview.update(layers);
                fresh = true;
                roomConfirmed = false;
                stage("ready");
              } catch (error) {
                if (!(error instanceof CaptureError)) throw error;
                fresh = false;
                preview.setStale(true);
                if (currentStage !== "setup-confirm" && currentStage !== "setup-failed" && currentStage !== "setup-unavailable") stage(error.issue);
              }
            } else if (snapshot && tracking && !fresh) {
              fresh = true;
              preview.setStale(false);
              stage("captured", snapshot.layerCount);
            }
            if (controls.result() && tracking) {
              result = controls.result();
              if (result && annotations.length) {
                const map = JSON.parse(result.map);
                result = { ...result, annotations: JSON.stringify({ schema_version: 1, status: "pending", source_id: "quest", map_id: map.map_id, map_revision: map.revision, frame: map.frame, clock_id: "webxr-frame-monotonic", annotations }) };
              }
              closing = true;
              endPromise = session.end().catch(() => { result = null; stage("error"); });
              void endPromise.then(() => finish());
              return;
            }
            try {
              const captured = controls.tick(() => captureScene(frame, space, time, sessionId, Date.now()));
              if (captured) {
                snapshot = captured;
                layers = JSON.parse(captured.map).layers;
                preview.update(layers);
                fresh = true;
                stage("captured", captured.layerCount);
              }
            } catch (error) {
              if (!(error instanceof CaptureError)) throw error;
              stage(error.issue);
            }
          }
          const raySource = Array.from(session.inputSources).find(source => source.handedness === "right" && source.targetRayMode === "tracked-pointer");
          const rayPose = !paused && tracking && fresh && raySource ? frame.getPose(raySource.targetRaySpace, space) : null;
          preview.updateRay(rayPose ?? null);
          if (pendingPoint && snapshot && !paused && tracking && !limited && fresh) {
            const source = pendingPoint;
            if (Array.from(session.inputSources).includes(source) && source.targetRayMode === "tracked-pointer") {
              const controllerPose = frame.getPose(source.targetRaySpace, space);
              if (controllerPose) {
                const annotation = preview.annotate(controllerPose, time);
                if (annotation) annotations.push(annotation);
              }
            }
          }
          pendingPoint = undefined;
          if ((report || onDiagnostics) && time - lastReport >= 2000) {
            lastReport = time;
            const status = paused ? "paused" : !tracking || !fresh ? "unavailable" : "capturing";
            const progress = poseProgress(pose, "local-" + sessionId, time);
            const accepted = fresh ? layers.length : 0;
            onDiagnostics?.({...sceneDetectionCounts(frame), tracking: progress.pose.tracking, accepted});
            report?.({status, accepted_count: accepted, ...(status === "unavailable" ? {reason: currentStage} : {}), ...progress});
          }
          drawHud();
          renderer.render(scene, camera);
        } catch {
          cancel("error");
        }
      });
    });
    if (result) stage("finished");
    return result;
  } finally {
    active = false;
    clearTimeout(timeout);
    signal.removeEventListener("abort", reset);
    session.removeEventListener("select", select);
    session.removeEventListener("squeeze", squeeze);
    session.removeEventListener("visibilitychange", visibility);
    session.removeEventListener("end", ended);
    reference?.removeEventListener("reset", reset);
    renderer.setAnimationLoop(null);
    if (!closing) await session.end().catch(() => {});
    await endPromise;
    preview.dispose();
    hud.material.dispose();
    hud.geometry.dispose();
    texture.dispose();
    renderer.dispose();
  }
}
