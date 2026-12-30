import * as THREE from "three";
import { drawVisionResult, startVisionStream, type VisionResult } from "@/lib/optional-modules/vision-stream";
import {safePresentation} from "./catalog-presentation";

type Sensor = { width: number; height: number };
type CameraView = XRView & { camera?: Sensor };
type Binding = XRWebGLBinding & { getCameraImage: (sensor: Sensor) => WebGLTexture | null };

// Only explicit Raw Camera Access qualifies. Never use an unrelated webcam,
// a robot feed or a fabricated stereo pair when the browser hides passthrough.
export function cameraView(views: readonly CameraView[]) {
  return views.find(view => view.camera && view.eye !== "right")?.camera;
}

export function previewSize(sensor: Sensor) {
  const scale = Math.min(1, 640 / Math.max(sensor.width, sensor.height));
  const w = Math.round(sensor.width * scale), h = Math.round(sensor.height * scale);
  if (!Number.isFinite(w + h) || Math.min(w, h) < 64) throw new RangeError("camera");
  return { w, h };
}

// Read the opaque texture inside its XR frame. Flip UV vertically because
// readPixels starts at the lower left, whereas ImageData starts at the top.
export function cameraSampler(renderer: THREE.WebGLRenderer, source: HTMLCanvasElement) {
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const scene = new THREE.Scene();
  const texture = new THREE.ExternalTexture();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: texture }));
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  lens.position.z = 1;
  texture.repeat.y = -1;
  texture.offset.y = 1;
  scene.add(quad);
  const ctx = source.getContext("2d")!;
  function read(sensor: Sensor) {
    const { w, h } = previewSize(sensor);
    const binding = renderer.xr.getBinding() as Binding;
    const image = binding.getCameraImage(sensor);
    if (!image) throw new Error("camera");
    texture.sourceTexture = image;
    const prior = renderer.getRenderTarget();
    try {
      renderer.xr.enabled = false;
      target.setSize(w, h);
      renderer.setRenderTarget(target);
      renderer.render(scene, lens);
      const data = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(target, 0, 0, w, h, data);
      if (source.width !== w || source.height !== h) {
        source.width = w;
        source.height = h;
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), w, h), 0, 0);
    } finally {
      renderer.setRenderTarget(prior);
      renderer.xr.enabled = true;
    }
  }
  return { read, dispose() {
    target.dispose();
    texture.dispose();
    quad.material.dispose();
    quad.geometry.dispose();
  } };
}

export async function viewQuestCamera(session: XRSession, exitHint: string) {
  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const raw = document.createElement("canvas");
  const reader = cameraSampler(renderer, raw);
  const preview = document.createElement("canvas");
  const ctx = preview.getContext("2d")!;
  const texture = new THREE.CanvasTexture(preview);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture }));
  scene.add(panel);
  let stop: (() => void) | undefined;
  let latest: VisionResult | null = null;
  let last = -Infinity;
  let fresh = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await renderer.xr.setSession(session);
    await new Promise<void>((resolve, reject) => {
      const finish = () => resolve();
      session.addEventListener("end", finish, { once: true });
      session.addEventListener("select", finish, { once: true });
      session.addEventListener("visibilitychange", () => {
        if (session.visibilityState !== "visible") finish();
      });
      timeout = setTimeout(() => reject(new Error("camera")), 5000);
      renderer.setAnimationLoop((time, frame) => {
        try {
          const space = renderer.xr.getReferenceSpace();
          const pose = space && frame?.getViewerPose(space);
          if (!pose || session.visibilityState !== "visible") {
            fresh = false;
            return;
          }
          if (time - last >= 250) {
            const sensor = cameraView(pose.views);
            if (!sensor) throw new Error("camera");
            reader.read(sensor);
            clearTimeout(timeout);
            last = time;
            fresh = true;
            stop ??= startVisionStream({
              source: "quest",
              getFrame: () => fresh && performance.now() - last < 500 ? raw : null,
              onResult: result => { latest = safePresentation(result, false); },
            });
            preview.width = raw.width;
            preview.height = raw.height + 38;
            ctx.drawImage(raw, 0, 0);
            drawVisionResult(ctx, latest, 0, 0, raw.width, raw.height);
            ctx.fillStyle = "#071728";
            ctx.fillRect(0, raw.height, raw.width, 38);
            ctx.fillStyle = "#61f1cf";
            ctx.font = "bold 18px sans-serif";
            ctx.fillText("Vision · " + (latest?.objects.length ?? "…") + "   " + exitHint, 10, raw.height + 25, raw.width - 20);
            panel.scale.set(1, preview.height / preview.width, 1);
            texture.needsUpdate = true;
          }
          const { position, orientation } = pose.transform;
          panel.position.set(position.x, position.y, position.z);
          panel.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
          panel.translateZ(-1.35);
          renderer.render(scene, camera);
        } catch (error) {
          reject(error);
        }
      });
    });
  } finally {
    clearTimeout(timeout);
    renderer.setAnimationLoop(null);
    stop?.();
    reader.dispose();
    panel.material.dispose();
    panel.geometry.dispose();
    texture.dispose();
    renderer.dispose();
  }
}
