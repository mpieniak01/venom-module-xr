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
