import { createGuide } from "./guide";
import { recorder } from "./telemetry";
import { SessionCheck } from "./check";
import * as THREE from "three";
import { Simulator, hands } from "./controls";
import { drawHUD, width, height, screen } from "./hud";

export async function enter(
  session: XRSession,
  video: HTMLVideoElement,
  live: () => boolean,
  onEnd: (summary: string) => void,
  trace: (stage: "renderer" | "binding" | "bound" | "frame") => void,
) {
  const check = new SessionCheck();
  trace("renderer");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setClearColor(0x040b14);
  const scene = new THREE.Scene();
  const guides = {
    left: createGuide(scene, "left"),
    right: createGuide(scene, "right"),
  };
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 40);
  scene.fog = new THREE.FogExp2(0x040b14, 0.11);
  const grid = new THREE.GridHelper(36, 60, 0x285069, 0x142d40);
  grid.position.y = -1.65;
  scene.add(grid);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const hud = new THREE.CanvasTexture(canvas);
  const feed = new THREE.VideoTexture(video);
  const panel = new THREE.Group();
  scene.add(panel);
  const sim = new Simulator();
  const scale = 3.2 / width;
  function plane(
    texture: THREE.Texture,
    w: number,
    h: number,
    transparent: boolean,
  ) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w * scale, h * scale),
      new THREE.MeshBasicMaterial({ map: texture, transparent, fog: false }),
    );
    panel.add(mesh);
    return mesh;
  }
  const overlay = plane(hud, width, height, true);
  const picture = plane(feed, screen.w, screen.h, false);
  picture.position.x = (screen.x + (screen.w - width) / 2) * scale;
  const angles = new THREE.Euler(0, 0, 0, "YXZ");
  let previous = 0,
    lastHUD = -Infinity,
    closed = false,
    centered = false;
  const log = recorder(check, video);
  function dispose() {
    if (closed) return;
    closed = true;
    renderer.setAnimationLoop(null);
    for (const mesh of [overlay, picture, grid]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    guides.left.dispose();
    guides.right.dispose();
    hud.dispose();
    feed.dispose();
    renderer.dispose();
    onEnd(log.finish());
  }
  session.addEventListener("end", () => queueMicrotask(dispose), {
    once: true,
  });
  session.addEventListener("visibilitychange", () => {
    log.save(session.visibilityState === "visible" ? "visible" : "hidden");
    check.sample(0, undefined, false);
    sim.step({}, 0);
    previous = 0;
  });
  try {
    trace("binding");
    await renderer.xr.setSession(session);
    trace("bound");
    let rendered = false;
    if (closed) return;
    renderer.setAnimationLoop((time, frame) => {
      if (!frame || closed) return;
      const space = renderer.xr.getReferenceSpace();
      const pose = space && frame.getViewerPose(space);
      const grips: Partial<Record<XRHandedness, DOMPointReadOnly>> = {};
      const input =
        pose && session.visibilityState === "visible"
          ? hands(session.inputSources, (source) => {
              const grip = frame.getPose(
                source.gripSpace ?? source.targetRaySpace,
                space!,
              );
              if (grip) grips[source.handedness] = grip.transform.position;
              return !!grip;
            })
          : {};
      for (const side of ["left", "right"] as const)
        guides[side].update(input[side], grips[side], pose?.transform.position);
      if (pose) {
        const { orientation: q, position: p } = pose.transform;
        angles.setFromQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
        if (!centered) {
          panel.rotation.y = angles.y;
          panel.position.set(p.x, p.y, p.z);
          centered = true;
        }
      }
      check.left ||= !!input.left;
      check.right ||= !!input.right;
      if (input.left?.buttons[4]?.pressed) {
        void session.end();
        return;
      }
      sim.step(input, previous ? (time - previous) / 1000 : 1);
      check.movement ||= sim.moving;
      check.stop ||= !!input.right?.buttons[5]?.pressed;
      previous = time;
      for (const mesh of [overlay, picture]) {
        mesh.position.z = -sim.distance - (mesh === picture ? 0.002 : 0);
        mesh.position.y =
          sim.height -
          (mesh === picture ? (screen.y + (screen.h - height) / 2) * scale : 0);
      }
      if (time - lastHUD >= 50) {
        const quality =
          live() &&
          !video.paused &&
          video.readyState >= 2 &&
          session.visibilityState === "visible"
            ? video.getVideoPlaybackQuality()
            : undefined;
        picture.visible = check.sample(
          time,
          quality
            ? quality.totalVideoFrames - quality.droppedVideoFrames
            : undefined,
          !!input.left && !!input.right,
          sim.moving,
        );
        log.save("sample");
        drawHUD(
          ctx,
          sim,
          input,
          picture.visible,
          true,
          Math.round((-angles.y * 180) / Math.PI),
          Math.round((angles.x * 180) / Math.PI),
        );
        hud.needsUpdate = true;
        lastHUD = time;
      }
      renderer.render(scene, camera);
      if (!rendered && pose && session.visibilityState === "visible") {
        rendered = true;
        trace("frame");
      }
    });
  } catch (error) {
    await session.end().catch(() => {});
    dispose();
    throw error;
  }
}
