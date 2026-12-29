import * as THREE from "three";
import { captureScene, captureControls, hasSceneDetection, CaptureError, type SceneCapture } from "./spatial-capture";

export type CaptureStage = "starting" | "ready" | "captured" | "empty" | "tracking" |
  "invalid" | "limit" | "unavailable" | "cancelled" | "error" | "finished" | "permission";

export function captureMessage(stage: CaptureStage, detail?: number) {
  switch (stage) {
    case "starting": return "Uruchamianie sesji AR i uprawnień…";
    case "ready": return "Naciśnij spust, aby pobrać scenę";
    case "captured": return "Zapisano warstwy: " + detail + ". Spust: zakończ i przygotuj pliki.";
    case "empty": return "Brak geometrii. Uzupełnij Space Setup Questa i spróbuj ponownie.";
    case "tracking": return "Brak śledzenia pozycji sceny. Rozejrzyj się i ponów spust.";
    case "invalid": return "Nieprawidłowa geometria lub pozycja. Ponów spust.";
    case "limit": return "Scena przekracza limit eksportu. Zakończ sesję.";
    case "unavailable": return "WebXR nie udostępnia geometrii sceny lub wymaganej funkcji.";
    case "cancelled": return "Sesja przerwana. Brak plików do eksportu.";
    case "error": return "Nie udało się uruchomić pozyskiwania sceny.";
    case "permission": return "Brak zgody lub dostępu do danych przestrzennych WebXR.";
    case "finished": return "Scena gotowa do zapisania na urządzeniu.";
  }
}

export function startFailure(error: unknown): CaptureStage {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "permission";
    if (error.name === "NotSupportedError") return "unavailable";
  }
  return "error";
}

export async function collectQuestScene(
  session: XRSession,
  signal: AbortSignal,
  onStage: (stage: CaptureStage, detail?: number) => void,
): Promise<SceneCapture | null> {
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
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
  let endPromise: Promise<void> | undefined;
  let currentStage: CaptureStage = "starting";
  let reference: XRReferenceSpace | null = null;
  let firstFrame = Infinity;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let finish: () => void = () => {};

  function stage(value: CaptureStage, detail?: number) {
    if (value === currentStage) return;
    currentStage = value;
    onStage(value, detail);
    if (!context) return;
    context.fillStyle = "#071728";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#61f1cf";
    context.font = "bold 50px sans-serif";
    context.fillText("Venom · Mapa przestrzenna", 30, 70);
    context.fillStyle = "#ebf7ff";
    context.font = "34px sans-serif";
    context.fillText(captureMessage(value, detail), 30, 145, canvas.width - 60);
    context.fillText("Wyjdź systemowym menu, aby anulować", 30, 230);
    texture.needsUpdate = true;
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
    if (active && !closing && session.visibilityState === "visible") controls.select();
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
    if (session.visibilityState !== "visible") cancel("cancelled");
  }
  session.addEventListener("end", ended);
  session.addEventListener("select", select);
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
        if (closing || !frame || session.visibilityState !== "visible") return;
        try {
          clearTimeout(timeout);
          firstFrame = Math.min(time, firstFrame);
          // Some runtimes take a few seconds to expose room data after session creation.
          if (time - firstFrame > 3000 && !hasSceneDetection(frame)) {
            cancel("unavailable");
            return;
          }
          if (controls.result()) {
            result = controls.result();
            closing = true;
            endPromise = session.end().catch(() => { result = null; stage("error"); });
            void endPromise.then(() => finish());
            return;
          }
          try {
            const captured = controls.tick(() => captureScene(frame, space, time, sessionId, Date.now()));
            if (captured) stage("captured", captured.layerCount);
          } catch (error) {
            if (!(error instanceof CaptureError)) throw error;
            stage(error.issue);
          }
          const pose = frame.getViewerPose(space);
          if (!pose) return;
          const { position, orientation } = pose.transform;
          hud.position.set(position.x, position.y, position.z);
          hud.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
          hud.translateZ(-1.6);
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
    session.removeEventListener("visibilitychange", visibility);
    session.removeEventListener("end", ended);
    reference?.removeEventListener("reset", reset);
    renderer.setAnimationLoop(null);
    if (!closing) await session.end().catch(() => {});
    await endPromise;
    hud.material.dispose();
    hud.geometry.dispose();
    texture.dispose();
    renderer.dispose();
  }
}
