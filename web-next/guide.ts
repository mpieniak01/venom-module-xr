import * as THREE from "three";
import { stick, type Robot, type Pad } from "./controls";

// Keep the full label on its own side of the viewer, even for crossed grips.
// The first column of the viewer transform is the local right axis in world space.
export function guideOffset(left: boolean, lateral: number, width: number) {
  const edge = width / 2 + 0.035;
  return left ? Math.min(0, -edge - lateral) : Math.max(0, edge - lateral);
}
export function createGuide(scene: THREE.Scene, side: "left" | "right") {
  const left = side === "left";
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext("2d")!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.visible = false;
  sprite.renderOrder = 10;
  scene.add(sprite);
  let signature = "";
  const teal = "#61f1cf",
    amber = "#ffcc75",
    dim = "#9eb4c9";
  function paint(pad: Pad, robot?: Robot | "teleop" | "rider-demo" | "rider-live") {
    const [x, y] = stick(pad);
    const states = Array.from({ length: 6 }, (_, i) =>
      pad.buttons[i]?.pressed ? 2 : pad.buttons[i]?.touched ? 1 : 0,
    );
    const pressure = Math.round((pad.buttons[0]?.value || 0) * 100);
    const key =
      (robot ?? "") +
      pressure +
      ":" +
      states.join("") +
      ":" +
      Math.round(10 * x) +
      ":" +
      Math.round(10 * y);
    if (signature === key) return;
    signature = key;
    ctx.clearRect(0, 0, 512, 384);
    function rect(
      x: number,
      y: number,
      w: number,
      h: number,
      r: number,
      color: string,
    ) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = color;
      ctx.fill();
    }
    function text(
      t: string,
      x: number,
      y: number,
      size: number,
      color: string,
    ) {
      ctx.fillStyle = color;
      ctx.font = "bold " + size + "px Arial";
      ctx.textAlign = "center";
      ctx.fillText(t, x, y);
    }
    function color(i: number) {
      return states[i] === 2 ? amber : states[i] === 1 ? teal : dim;
    }
    rect(4, 4, 504, 376, 40, "rgba(7,22,37,.96)");
    const accent = left ? "#ff918d" : teal;
    text(left ? "LEWY   ·   HAMULEC" : "PRAWY   ·   GAZ", 256, 49, 33, accent);
    rect(93, 75, 326, 203, 100, "#213a50");
    rect(156, 64, 200, 16, 8, color(0));
    if (pressure > 0) rect(156, 64, 2 * pressure, 16, 8, accent);
    rect(left ? 419 : 75, 155, 18, 77, 9, color(1));
    const sx = left ? 176 : 336;
    rect(sx - 65, 110, 130, 130, 65, states[3] === 2 ? amber : teal);
    rect(sx - 57, 118, 114, 114, 57, "#092032");
    rect(
      sx - 31 + x * 25,
      144 - y * 25,
      62,
      62,
      31,
      states[3] === 2 ? amber : teal,
    );
    for (const i of [4, 5]) {
      const bx = left ? (i === 4 ? 299 : 339) : i === 4 ? 213 : 173;
      const by = i === 4 ? 213 : 133;
      rect(bx - 34, by - 34, 68, 68, 34, color(i));
      text((left ? "XY" : "AB")[i - 4], bx, by + 12, 36, "#071625");
    }
    const hint =
      robot === "rider" || robot === "rider-demo" || robot === "rider-live"
        ? left
          ? "↕ jazda   ↗ łuki"
          : "↔ obrót w miejscu"
        : robot === "teleop"
          ? left
            ? "↕ jazda   ↗ łuki"
            : "↕ kamera   ↔ obrót"
          : left
            ? robot === "loona" ? "↕ przód / tył" : "↕ przód / tył   ↔ skręt"
            : "↕ głowa   ↔ obrót w miejscu";
    text(
      robot !== "rider" && robot !== "rider-demo" && robot !== "rider-live" && !left && states[3] === 2
        ? "Klik · centruj głowę"
        : hint,
      256,
      309,
      29,
      "#effaff",
    );
    text(
      pressure
        ? (left ? "Hamulec" : "Gaz") + " · " + pressure + "%"
        : robot === "rider-live"
          ? (left ? "X  Wyjście   ·   Hamulec" : "B  STOP   ·   Gaz")
          : states[1]
          ? "Chwyt · bez funkcji"
          : left
            ? robot && robot !== "teleop" && robot !== "rider-demo"
              ? "Klik  Profil    X  Wyjście"
              : "X  Wyjście     Y  Wolny"
            : robot === "rider" || robot === "rider-demo"
              ? "A  Reset    B  Stop"
              : robot === "teleop"
                ? "Klik  Centruj   A / B  Stop"
                : "Klik  Centruj   A  Reset   B  Stop",
      256,
      355,
      26,
      pressure ? accent : dim,
    );
    map.needsUpdate = true;
  }
  return {
    update(
      pad: Pad | undefined,
      p: DOMPointReadOnly | undefined,
      viewer: XRRigidTransform | undefined,
      robot?: Robot | "teleop" | "rider-demo" | "rider-live",
    ) {
      const threshold = sprite.visible ? 0.64 : 0.56;
      sprite.visible = false;
      if (!pad || !p || !viewer) return;
      const head = viewer.position;
      if (p.y < head.y - threshold) return;
      const d = Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z);
      if (d < 0.15) return;
      const w = Math.min(0.23, d * 0.42);
      const [rx, ry, rz] = viewer.matrix;
      const y = p.y + 0.075;
      const lateral =
        (p.x - head.x) * rx + (y - head.y) * ry + (p.z - head.z) * rz;
      const shift = guideOffset(left, lateral, w);
      sprite.position.set(p.x + shift * rx, y + shift * ry, p.z + shift * rz);
      sprite.scale.set(w, w * 0.75, 1);
      sprite.visible = true;
      paint(pad, robot);
    },
    dispose() {
      scene.remove(sprite);
      material.dispose();
      map.dispose();
    },
  };
}
