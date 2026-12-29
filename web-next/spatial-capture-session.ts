import * as THREE from "three";
import { captureScene, captureControls, sceneLayers, hasSceneDetection, CaptureError, type SceneCapture, type SceneLayer } from "./spatial-capture";
import { ScenePreview, type SurfaceAnnotation } from "./spatial-scene-preview";
import { poseProgress, type Progress } from "./spatial-scan-transfer";
import { captureMessage, type CaptureStage, type SpatialCaptureLabels } from "./spatial-capture-labels";

export function startFailure(error: unknown): CaptureStage {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "permission";
    if (error.name === "NotSupportedError") return "unavailable";
  }
  return "error";
}

type RoomSession = XRSession & { initiateRoomCapture?: () => Promise<void> };

export async function collectQuestScene(
  session: XRSession,
  signal: AbortSignal,
  onStage: (stage: CaptureStage, detail?: number) => void,
  labels: SpatialCaptureLabels,
  report?: (progress: Progress) => void,
  connection?: () => string,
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
  canvas.height = 300;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const hud = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: texture }));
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
  const sectors = new Set<number>();
  const annotations: SurfaceAnnotation[] = [];
  const previousButtons = new Map<XRInputSource, boolean[]>();
  let lastHud = "";
  let lastReport = -Infinity;

  function drawHud() {
    if (!context) return;
    const message = captureMessage(labels, currentStage, detail);
    const counts = labels.previewCounts(layers.filter(layer => layer.kind === "polygon").length, layers.filter(layer => layer.kind === "mesh").length, sectors.size, annotations.length, !fresh, limited);
    const connectionText = connection?.() ?? "";
    const controlsText = currentStage === "empty" || currentStage === "setup-confirm"
      ? labels.roomHelp : labels.hudControls;
    const signature = [message, counts, controlsText, connectionText].join("|");
    if (signature === lastHud) return;
    lastHud = signature;
    context.fillStyle = "#071728";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#61f1cf";
    context.font = "bold 42px sans-serif";
    context.fillText(labels.hudTitle + (connectionText ? " · " + connectionText : ""), 30, 55, canvas.width - 60);
    context.fillStyle = "#ebf7ff";
    context.font = "34px sans-serif";
    context.fillText(message, 30, 115, canvas.width - 60);
    context.font = "29px sans-serif";
    context.fillText(counts, 30, 170, canvas.width - 60);
    context.fillText(controlsText, 30, 225, canvas.width - 60);
    context.fillText(labels.hudCancel, 30, 275, canvas.width - 60);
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
    sectors.clear();
    fresh = false;
    lastPreview = -Infinity;
    firstFrame = Infinity;
    stage(success ? "ready" : "setup-failed");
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
      stage("ready");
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
          }
          sampleButtons();
          if (!paused) {
            const sector = preview.updateHeading(pose ?? null);
            if (sector !== undefined) sectors.add(sector);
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
            } else if (snapshot && tracking && currentStage === "tracking") {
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
          if (report && time - lastReport >= 2000) {
            lastReport = time;
            const status = paused ? "paused" : !tracking || !fresh ? "unavailable" : "capturing";
            report({status, accepted_count: fresh ? layers.length : 0, ...poseProgress(pose, "local-" + sessionId, time)});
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
