import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export * from "./hud-vision"; export * from "./quest-vision"; export * from "./catalog-presentation";', resolveDir: process.cwd() + "/web-next" },
  platform: "node", format: "esm", bundle: true, write: false,
});
const { hudVision, cameraView, previewSize, catalogObject, safePresentation, shortName, semanticObjectName } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"),
);

test("Quest samples one actual XR view with bounded dimensions, never fabricates a stereo pair", () => {
  const camera = { width: 1440, height: 1080 };
  assert.equal(cameraView([]), undefined);
  assert.equal(cameraView([{ eye: "right", camera }]), undefined);
  assert.equal(cameraView([{ eye: "none", camera }]), camera);
  assert.equal(cameraView([{ eye: "right", camera: {} }, { eye: "left", camera }]), camera);
  assert.deepEqual(previewSize(camera), { w: 640, h: 480 });
  assert.deepEqual(previewSize({ width: 320, height: 240 }), { w: 320, h: 240 });
  assert.throws(() => previewSize({ width: 0, height: 10 }), RangeError);
});

for (const source of ["rider", "loona"]) {
  test(source + " samples the attached feed and draws only fresh boxes within the HUD viewport", async t => {
    const input = source === "rider" ? { width: 320, height: 240 }
      : { videoWidth: 320, videoHeight: 240, readyState: 3, paused: false, ended: false };
    const seen = [], boxes = [], messages = [], labels = [];
    globalThis.document = { documentElement: { lang: "pl" }, createElement: () => ({
      getContext: () => ({ drawImage: node => seen.push(node) }),
      toDataURL: () => "data:image/jpeg;base64,AABB",
    }) };
    t.after(() => { delete globalThis.document; });
    t.mock.method(globalThis, "fetch", async (path, request) => {
      const packet = JSON.parse(request.body);
      messages.push([path, packet.source_id, packet.rgb]);
      // Older hosts have no quality field.
      const quality = source === "rider" ? { state: "low_light", luma_median: 17, enhanced: true } : undefined;
      return Response.json({ ...packet, profile: "hog", origin: "upload", width: 320, height: 240, quality,
        objects: [{ bbox:[80,60,160,120], label:"a", motion:"moving", center_offset:[-0.25,-0.25], distance_m:null, track_id:3, score:1 }] });
    });
    const ctx = new Proxy({
      measureText: () => ({width: 10}),
      fillText: label => labels.push(label),
      strokeRect: (...args) => boxes.push(args),
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const area = { x: 32, y: 92, w: 1088, h: 816 };
    const vision = hudVision(source, input);
    t.after(vision.stop);
    assert.equal(vision.header(true).detail, "Czekam na analizę");
    assert.equal(vision.header(false).detail, "Brak obrazu");
    vision.draw(ctx, area);
    vision.stop();
    await wait(5);
    assert.deepEqual(messages, []);
    vision.draw(ctx, area);
    await wait(20);
    vision.draw(ctx, area);
    assert.deepEqual(seen, [input]);
    assert.deepEqual(messages, [["/api/vision/v1/live", source, "AABB"]]);
    assert.deepEqual(boxes, [[304,296,272,204]]);
    assert.equal(labels.length,1);
    assert.match(labels[0], /^(?:#3 )?a 100%$/);
    assert.deepEqual(vision.header(true), {
      title: "Vision · Obiekty 1",
      detail: source === "rider" ? "Słabe światło · Ruch #3" : "Ruch #3",
      warning: true,
    });
    const pointer = { x: 0.3, y: 0.3 };
    vision.point(pointer, false, false);
    assert.match(vision.header(true).title, /Y · wybierz/);
    vision.point(pointer, true, false);
    assert.match(vision.header(true).detail, /Ruch #3/);
    assert.doesNotMatch(vision.header(true).detail, /Symulacja|STOP|%/);
    vision.point({ x: 0.95, y: 0.95 }, true, false);
    assert.equal(vision.header(true).title, "Cel #3 · a", "held button does not retarget");
    vision.draw(ctx, area);
    assert.deepEqual(boxes.pop(), [304,296,272,204]);
    boxes.pop();
    vision.point(pointer, false, false);
    vision.point(pointer, true, false);
    assert.match(vision.header(true).title, /Y · wybierz/, "second click deselects");
    vision.point(pointer, false, false);
    vision.point(pointer, true, false);
    vision.point(undefined, true, true);
    assert.doesNotMatch(vision.header(true).title, /Cel #/);
    const later = performance.now() + 1500;
    t.mock.method(performance, "now", () => later);
    assert.equal(vision.header(true).detail, "Wynik wygasł");
    vision.draw(ctx, area);
    assert.equal(boxes.length, 1, "stale track and its motion summary expire together");
    vision.stop();
    assert.equal(vision.header(true).detail, "Czekam na analizę");
    vision.draw(ctx, area);
    assert.equal(boxes.length, 1, "no retained overlay after suspension or camera loss");
  });
}

for (const [language, state, detail, motions = []] of [
  ["pl", "too_dark", "Za ciemno"],
  ["pl", "low_contrast", "Niski kontrast · Nie wykryto ruchu", ["static", "static"]],
  ["de-DE", "overexposed", "Überbelichtet · Bewegung unklar", ["unknown"]],
  ["en-US", "low_contrast", "Low contrast · No motion detected", ["static"]],
  ["pl", "low_light", "Słabe światło · Ruch #1 #2 #3 +1", Array(4).fill("moving")],
  ["pl", "ok", ""],
  ["pl", "offline", "Brak analizy"],
  ["pl", "no-frame", "Brak obrazu"],
]) {
  test("Vision motion and image quality status · " + state, async t => {
    globalThis.document = { documentElement: { lang: "pl" }, createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => "data:image/jpeg;base64,AABB",
    }) };
    t.after(() => { delete globalThis.document; });
    const objects = motions.map((motion, i) => ({
      bbox: [80,60,160,120], label: "a", center_offset: [-0.25,-0.25], distance_m: null,
      track_id: i + 1, score: 1, motion,
    }));
    if (objects.length === 2) objects[1].track_id = objects[0].track_id;
    t.mock.method(globalThis, "fetch", async (_, request) => state === "offline"
      ? new Response(null, { status: 503 })
      : Response.json({ ...JSON.parse(request.body), profile: "hog", origin: "upload",
        width: 320, height: 240, objects, quality: { state, luma_median: 10, enhanced: false } }));
    const vision = hudVision("loona", { width: state === "no-frame" ? 0 : 320, height: 240 }, language);
    t.after(vision.stop);
    vision.draw({}, { x: 32, y: 92, w: 1088, h: 816 });
    await wait(20);
    const header = vision.header(true);
    assert.equal(header.detail, detail);
    if (objects.length === 2) {
      vision.point({ x: 0.3, y: 0.3 }, true, false);
      assert.match(vision.header(true).title, /Y · wybierz/, "ambiguous ID cannot be selected");
    }
    assert.equal(header.warning, state !== "ok");
    assert.equal(header.title.endsWith(" 0"), state === "ok" || state === "too_dark");
  });
}


test("catalogue labels require an explicit current frame and confirmed decision", () => {
  const object = {label:"chair", track_id:3, score:.8, association_status:"confirmed", catalog_object_id:"chair-1", object_display_name:"Desk chair", catalog_revision:2};
  const result = {source_id:"rider",session_id:"session",sequence:2,observation_capability:1,
    frame_ref:{source_id:"rider",session_id:"session",sequence:2,device_id:"device",epoch:"epoch",sha256:"a".repeat(64)},objects:[object]};
  assert.deepEqual(catalogObject(safePresentation(result,true).objects[0]),{id:"chair-1",name:"Desk chair"});
  assert.equal(catalogObject(safePresentation(result,false).objects[0]),null);
  assert.equal(catalogObject(safePresentation({...result,frame_ref:{...result.frame_ref,sequence:1}},true).objects[0]),null);
  for (const status of ["unknown","proposed","conflict","revoked"]) {
    const next = safePresentation({...result,objects:[{...object,association_status:status}]},true).objects[0];
    assert.equal(catalogObject(next),null);
    assert.equal(next.label,"chair");
  }
  assert.equal(Array.from(shortName("😀".repeat(40))).length,32);
});


test("Vision category labels from the shared producer survive XR presentation with an older host contract", () => {
  const object = { label: "chair", category_id: "chair", category_labels: { pl: "Krzesło", en: "Chair", de: "Stuhl" } };
  const presented = safePresentation({ objects: [object] }, false).objects[0];
  assert.equal(semanticObjectName(presented, "pl-PL"), "Krzesło");
  assert.equal(semanticObjectName(presented, "en-US"), "Chair");
  assert.equal(semanticObjectName(presented, "de-DE"), "Stuhl");
  assert.equal(semanticObjectName(presented, "fr"), "chair");
  assert.equal(semanticObjectName({ label: "chair" }, "pl"), "chair");
});
