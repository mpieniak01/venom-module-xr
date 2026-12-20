import * as THREE from "three";
import { stick, type Pad } from "./controls";

// A camera-facing diagram anchored to the tracked grip, not a physical overlay.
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
  function paint(pad: Pad) {
    const [x, y] = stick(pad);
    const states = Array.from({ length: 6 }, (_, i) =>
      pad.buttons[i]?.pressed ? 2 : pad.buttons[i]?.touched ? 1 : 0,
    );
    const key =
      states.join("") + ":" + Math.round(10 * x) + ":" + Math.round(10 * y);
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
    text(left ? "LEWY   ·   RUCH" : "PRAWY   ·   EKRAN", 256, 52, 34, teal);
    rect(93, 75, 326, 203, 100, "#213a50");
    rect(212, 64, 88, 17, 8, color(0));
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
    const pressed = !!(states[0] || states[1]);
    text(
      pressed
        ? states[0] > states[1] || (states[0] === states[1] && states[0] === 2)
          ? "Spust · bez funkcji"
          : "Chwyt · bez funkcji"
        : left
          ? "Puść drążek, aby stanąć"
          : "↕ wysokość   ↔ odległość",
      256,
      316,
      28,
      pressed
        ? Math.max(states[0], states[1]) === 2
          ? amber
          : teal
        : "#effaff",
    );
    text(
      left ? "X  Wyjście     Y  Wolny" : "A  Reset     B  Stop",
      256,
      358,
      26,
      dim,
    );
    map.needsUpdate = true;
  }
  return {
    update(
      pad: Pad | undefined,
      p: DOMPointReadOnly | undefined,
      head: DOMPointReadOnly | undefined,
    ) {
      sprite.visible = false;
      if (!pad || !p || !head || p.y < head.y - 0.64) return;
      const d = Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z);
      if (d < 0.15) return;
      sprite.position.set(p.x, p.y + 0.075, p.z);
      const w = Math.min(0.23, d * 0.42);
      sprite.scale.set(w, w * 0.75, 1);
      sprite.visible = true;
      paint(pad);
    },
    dispose() {
      scene.remove(sprite);
      material.dispose();
      map.dispose();
    },
  };
}
