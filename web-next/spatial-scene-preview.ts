import * as THREE from "three";
import type { SceneLayer } from "./spatial-capture";

type VisionTaxonomy = {
  categories: { category_id: string; labels: Partial<Record<string, string>> }[];
  mappings: { provider: string; profile: string; raw_label: string; category_id: string }[];
  model_classes: Record<string, { class_id: number; raw_label: string; category_id: string }[]>;
};
type TaxonomyApi = {
  getVisionTaxonomy?: () => Promise<VisionTaxonomy>;
  visionSemanticName?: (value: VisionTaxonomy, provider: string, profile: string, label: string, language: string) => string;
};

const colors = { plane: 0x61f1cf, mesh: 0x79aaff, ray: 0xf9e468, point: 0xffae70 };
type Entry = { object: THREE.LineLoop | THREE.Mesh; pick: THREE.Mesh; label?: THREE.Sprite; semantic?: string; displayLabel?: string };
export type SurfaceAnnotation = { layer_id: string; position: [number, number, number]; monotonic_ms: number };

export function viewSector(forward: THREE.Vector3): number | undefined {
  if (Math.hypot(forward.x, forward.z) < 0.1) return undefined;
  return Math.floor((Math.atan2(forward.x, -forward.z) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 6));
}

function polygonTriangles(points: SceneLayer["vertices"]) {
  const origin = new THREE.Vector3(...points[0]);
  const normal = new THREE.Vector3();
  for (let i = 0; i < points.length; i++) {
    const a = new THREE.Vector3(...points[i]).sub(origin);
    const b = new THREE.Vector3(...points[(i + 1) % points.length]).sub(origin);
    normal.add(a.cross(b));
  }
  const axes = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
  const drop = axes.indexOf(Math.max(...axes));
  const indices = [0, 1, 2].filter(axis => axis !== drop);
  return THREE.ShapeUtils.triangulateShape(points.map(point => new THREE.Vector2(point[indices[0]], point[indices[1]])), []);
}

function updateGeometry(object: THREE.LineLoop | THREE.Mesh, layer: SceneLayer, triangles?: number[][]) {
  let geometry = object.geometry;
  const previous = geometry.getAttribute("position");
  if (previous && (previous.count !== layer.vertices.length || geometry.getIndex()?.count !== (triangles ? triangles.length * 3 : undefined))) {
    geometry.dispose();
    object.geometry = geometry = new THREE.BufferGeometry();
  }
  const size = layer.vertices.length * 3;
  let attribute = geometry.getAttribute("position");
  if (!attribute || attribute.array.length !== size) {
    attribute = new THREE.BufferAttribute(new Float32Array(size), 3);
    geometry.setAttribute("position", attribute);
  }
  layer.vertices.forEach((point, index) => attribute.setXYZ(index, ...point));
  attribute.needsUpdate = true;
  if (triangles) {
    const indexSize = triangles.length * 3;
    let index = geometry.getIndex();
    if (!index || index.array.length !== indexSize) {
      index = new THREE.BufferAttribute(new Uint32Array(indexSize), 1);
      geometry.setIndex(index);
    }
    triangles.forEach((triangle, i) => triangle.forEach((value, j) => index!.setX(i * 3 + j, value)));
    index.needsUpdate = true;
  }
  geometry.computeBoundingSphere();
}

function makeLabel(text: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = "#071728";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#e9f9ff";
  context.font = "36px sans-serif";
  context.textAlign = "center";
  context.fillText(text, 256, 60, 480);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(0.65, 0.12, 1);
  return sprite;
}

export class ScenePreview {
  private readonly group = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly planeMaterial = new THREE.LineBasicMaterial({ color: colors.plane });
  private readonly meshMaterial = new THREE.MeshBasicMaterial({ color: colors.mesh, wireframe: true, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  private readonly pickMaterial = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  private readonly pointGeometry = new THREE.SphereGeometry(0.025, 8, 6);
  private readonly pointMaterial = new THREE.MeshBasicMaterial({ color: colors.point });
  private readonly points: THREE.Mesh[] = [];
  private readonly ray = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1, colors.ray, 0.08, 0.04);
  private readonly heading = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 0.28, 0x61f1cf, 0.06, 0.04);
  private labels = true;
  private taxonomy?: VisionTaxonomy;
  private taxonomyApi?: TaxonomyApi;
  constructor(scene: THREE.Scene, loadTaxonomy: () => Promise<TaxonomyApi> = () => import("@/lib/optional-modules/vision-stream") as unknown as Promise<TaxonomyApi>) {
    scene.add(this.group, this.ray, this.heading);
    this.ray.visible = this.heading.visible = false;
    if (typeof document !== "undefined") {
      void loadTaxonomy().then(async module => {
        this.taxonomyApi = module;
        this.taxonomy = await this.taxonomyApi.getVisionTaxonomy?.();
        for (const entry of this.entries.values()) this.updateLabel(entry);
      }).catch(() => {});
    }
  }
  setLabels(value: boolean) {
    this.labels = value;
    for (const entry of this.entries.values()) if (entry.label) entry.label.visible = value;
  }
  setStale(stale: boolean) {
    if (this.planeMaterial.transparent === stale) return;
    this.planeMaterial.transparent = stale;
    this.planeMaterial.opacity = stale ? 0.22 : 1;
    this.planeMaterial.needsUpdate = true;
    this.meshMaterial.opacity = stale ? 0.12 : 0.45;
  }
  update(layers: SceneLayer[]) {
    const present = new Set(layers.map(layer => layer.layer_id));
    for (const [id, entry] of this.entries) if (!present.has(id)) this.remove(id, entry);
    for (const layer of layers) {
      let entry = this.entries.get(layer.layer_id);
      if (!entry) {
        const geometry = new THREE.BufferGeometry();
        const object = layer.kind === "mesh" ? new THREE.Mesh(geometry, this.meshMaterial) : new THREE.LineLoop(geometry, this.planeMaterial);
        const pick = layer.kind === "mesh" ? object as THREE.Mesh : new THREE.Mesh(new THREE.BufferGeometry(), this.pickMaterial);
        entry = {object, pick};
        this.entries.set(layer.layer_id, entry);
        this.group.add(object);
        if (pick !== object) this.group.add(pick);
      }
      updateGeometry(entry.object, layer, layer.triangles);
      if (layer.kind === "polygon") updateGeometry(entry.pick, layer, polygonTriangles(layer.vertices));
      entry.semantic = layer.semantic;
      this.updateLabel(entry);
    }
    this.setStale(false);
  }
  updateHeading(pose: XRViewerPose | null) {
    this.heading.visible = !!pose && !pose.emulatedPosition;
    if (!pose || pose.emulatedPosition) return undefined;
    const {position, orientation} = pose.transform;
    const rotation = new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
    this.heading.position.set(position.x, position.y, position.z).add(new THREE.Vector3(0, -0.3, -0.65).applyQuaternion(rotation));
    this.heading.setDirection(forward);
    return viewSector(forward);
  }
  updateRay(pose: XRPose | null) {
    this.ray.visible = !!pose && !pose.emulatedPosition;
    if (!pose || pose.emulatedPosition) return;
    const {position, orientation} = pose.transform;
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w));
    this.ray.position.set(position.x, position.y, position.z);
    this.ray.setDirection(direction);
    const hit = this.pick(pose);
    this.ray.setLength(hit ? hit.distance : 1.5, 0.08, 0.04);
  }
  private pick(pose: XRPose) {
    if (pose.emulatedPosition) return undefined;
    const {position, orientation} = pose.transform;
    const origin = new THREE.Vector3(position.x, position.y, position.z);
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w));
    const raycaster = new THREE.Raycaster(origin, direction.normalize(), 0.02, 20);
    const picks = [...this.entries.values()].map(entry => entry.pick);
    this.group.updateMatrixWorld(true);
    return raycaster.intersectObjects(picks, false)[0];
  }
  annotate(pose: XRPose, time: number): SurfaceAnnotation | undefined {
    if (this.points.length >= 100) return undefined;
    const hit = this.pick(pose);
    if (!hit) return undefined;
    const matched = [...this.entries].find(([, entry]) => entry.pick === hit.object);
    if (!matched) return undefined;
    const point = new THREE.Mesh(this.pointGeometry, this.pointMaterial);
    point.position.copy(hit.point);
    this.group.add(point);
    this.points.push(point);
    return {layer_id: matched[0], position: hit.point.toArray(), monotonic_ms: time};
  }
  undo() { this.points.pop()?.removeFromParent(); }
  private updateLabel(entry: Entry) {
    const semantic = entry.semantic;
    const label = semantic && this.taxonomy ?
      (this.taxonomyApi?.visionSemanticName?.(this.taxonomy, "quest", "webxr-scene", semantic, document.documentElement.lang) ?? semantic) :
      semantic;
    if (entry.displayLabel !== label) {
      this.removeLabel(entry);
      entry.displayLabel = label;
      if (label) {
        entry.label = makeLabel(label);
        if (entry.label) this.group.add(entry.label);
      }
    }
    if (entry.label) {
      entry.label.position.copy(entry.object.geometry.boundingSphere!.center);
      entry.label.visible = this.labels;
    }
  }
  private removeLabel(entry: Entry) {
    if (!entry.label) return;
    entry.label.removeFromParent();
    entry.label.material.map?.dispose();
    entry.label.material.dispose();
    entry.label = undefined;
  }
  private remove(id: string, entry: Entry) {
    entry.object.removeFromParent();
    entry.object.geometry.dispose();
    if (entry.pick !== entry.object) { entry.pick.removeFromParent(); entry.pick.geometry.dispose(); }
    this.removeLabel(entry);
    this.entries.delete(id);
  }
  dispose() {
    for (const [id, entry] of this.entries) this.remove(id, entry);
    this.group.removeFromParent();
    this.ray.removeFromParent();
    this.heading.removeFromParent();
    this.ray.dispose();
    this.heading.dispose();
    [this.planeMaterial, this.meshMaterial, this.pickMaterial, this.pointGeometry, this.pointMaterial].forEach(resource => resource.dispose());
  }
}
