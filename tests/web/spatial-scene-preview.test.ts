import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { ScenePreview, viewSector } from "../../web-next/spatial-scene-preview.ts";
import type { SceneLayer } from "../../web-next/spatial-capture.ts";

const pose = {transform:{ position:{x:0,y:0,z:0}, orientation:{x:0,y:0,z:0,w:1}}, emulatedPosition:false} as XRPose;

test("headset sectors use actual horizontal orientation", () => {
  assert.equal(viewSector(new THREE.Vector3(0,0,-1)), 0);
  assert.equal(viewSector(new THREE.Vector3(1,0,0)), 3);
  assert.equal(viewSector(new THREE.Vector3(0,1,0)), undefined);
});

test("preview picks actual polygon and mesh surfaces, reuses geometry and removes stale layers", () => {
  const scene = new THREE.Scene();
  const preview = new ScenePreview(scene);
  const polygon: SceneLayer = {layer_id:"plane-1",kind:"polygon",vertices:[[-1,-1,-2],[1,-1,-2],[1,1,-2],[-1,1,-2]]};
  const mesh: SceneLayer = {layer_id:"mesh-1",kind:"mesh",vertices:[[-1,-1,-3],[1,-1,-3],[0,1,-3]],triangles:[[0,1,2]]};
  preview.update([polygon,mesh]);
  const group = scene.children[0] as THREE.Group;
  const geometry = (group.children[0] as THREE.LineLoop).geometry;
  const position = geometry.getAttribute("position");
  preview.update([polygon,mesh]);
  assert.equal((group.children[0] as THREE.LineLoop).geometry, geometry);
  assert.equal(geometry.getAttribute("position"), position);
  assert.deepEqual(preview.annotate(pose, 123), {layer_id:"plane-1",position:[0,0,-2],monotonic_ms:123});
  preview.undo();
  assert.equal(group.children.length, 3);
  preview.update([mesh]);
  assert.deepEqual(preview.annotate(pose, 124), {layer_id:"mesh-1",position:[0,0,-3],monotonic_ms:124});
  assert.equal(preview.annotate({...pose, emulatedPosition:true}, 125), undefined);
  preview.update([]);
  assert.equal(preview.annotate(pose, 126), undefined);
  preview.dispose();
  assert.equal(scene.children.length, 0);
});


test("late taxonomy localizes a static scene without another geometry update", async t => {
  const texts: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    documentElement: { lang: "pl" },
    createElement: () => ({ getContext: () => ({
      fillRect() {}, fillText(text: string) { texts.push(text); },
    }) }),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const scene = new THREE.Scene();
  let resolve!: (value: { categories: []; mappings: []; model_classes: {} }) => void;
  const taxonomy = new Promise<{ categories: []; mappings: []; model_classes: {} }>(done => { resolve = done; });
  const preview = new ScenePreview(scene, async () => ({
    getVisionTaxonomy: () => taxonomy,
    visionSemanticName: (_value, provider, profile, label, language) => {
      assert.deepEqual([provider, profile, label, language], ["quest", "webxr-scene", "floor", "pl"]);
      return "Podłoga";
    },
  }));
  t.after(() => preview.dispose());
  preview.update([{layer_id:"plane-1",kind:"polygon",semantic:"floor",vertices:[[-1,-1,-2],[1,-1,-2],[1,1,-2],[-1,1,-2]]}]);
  preview.setLabels(false);
  assert.deepEqual(texts, ["floor"]);
  resolve({ categories: [], mappings: [], model_classes: {} });
  await new Promise<void>(done => setImmediate(done));
  assert.deepEqual(texts, ["floor", "Podłoga"]);
  const group = scene.children[0] as THREE.Group;
  const sprites = group.children.filter(item => item instanceof THREE.Sprite);
  assert.equal(sprites.length, 1);
  assert.equal(sprites[0].visible, false);
  assert.deepEqual(sprites[0].position.toArray(), [0,0,-2]);
});
