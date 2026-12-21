// Isolated browser test. No network request can leave this intercepted origin.
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { valid, validEntry } from "../../web-next/records.mjs";

const usb = process.argv.includes("--keys");
const delayed = !usb && process.argv.includes("--delay-arm");
const direct = process.argv.includes("--direct");
const apk = process.argv.includes("--apk");
const asset = name => execFileSync("unzip", ["-p", "build/quest/VenomXR.apk", "assets/"+name],
  { maxBuffer: 8*1024*1024 });
const native = apk || usb || process.argv.includes("--touch");
const { outputFiles } = await build({
  stdin: { contents: apk ? `
    import { installQuest } from "./web-next/emulator";
    installQuest();
    window.samples = [];
    const panelFetch = window.fetch;
    window.fetch = (url, init) => {
      if (url === "/xr/telemetry") window.samples.push(JSON.parse(init.body));
      return panelFetch(url, init);
    };
  ` : `
    import { createRoot } from "react-dom/client";
    import App from "./web-next/panel";
    import { installQuest } from "./web-next/emulator";
    if (${native}) installQuest();
    window.samples=[];
    createRoot(document.querySelector("main")).render(
      <App saveAction={async item=>window.samples.push(item)}/>);
  `, loader: "tsx", resolveDir: process.cwd() },
  nodePaths: ["build/qa/node_modules"], bundle: true, jsx: "automatic", write: false,
  define: { ...(usb ? {"location.origin": JSON.stringify("http://127.0.0.1:3300")} : {}), "process.env.NODE_ENV": '"production"'},
});
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({serviceWorkers:"block", ...(native ? {userAgent:"Mozilla/5.0 (Quest 3) OculusBrowser/40.0"} : {}), // IWER sizes the stereo framebuffer from the viewport. Keep SwiftShader
    // responsive on CPU-only runners without changing the XR watchdog.
    viewport: native ? {width:360,height:270} : {width:720,height:540}});
  page.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:47123";
  const calls = [], errors = [], visionSources = [];
  // Reproduce a release reaching Pi ahead of an in-flight renewal on Quest.
  const race = native && !usb && !delayed && !process.argv.includes("--trace-course");
  const inFlight = Promise.withResolvers(), released = Promise.withResolvers();
  let rejected;
  let resumeArm;
  const armWait = new Promise(resolve => { resumeArm = resolve; });
  let jpeg, badJpeg = false, seq = 0, freeze = false, preview = false;
  const config = { device_id:"rider-pi", session:"fixture", device_guard_version:1,
    devices:[{id:"rider-pi",mode:"device"}] };
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    const path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (apk && path === "/panel.js") return route.fulfill({ contentType:"text/javascript", body:asset("panel.js") });
    if (apk && path === "/xr/telemetry") return route.fulfill({ status:204 });
    if (apk && path === "/xr") return route.fulfill({ contentType:"text/html", body:asset("index.html") });
    if (path === "/xr") return route.fulfill({ contentType:"text/html", body:"<main></main>" });
    if (path === "/api/vision/v1/live") {
      const row = req.postDataJSON();
      visionSources.push(row.source_id);
      // Exercise failure isolation: a missing optional module cannot own the pilot.
      return route.fulfill({ status:503 });
    }
    if (path === "/api/v1/rider/config") return route.fulfill({json:config});
    if (req.headers()["x-rider-device-session"] !== config.session ||
        req.headers()["x-rider-session"] !== config.session) return route.abort();
    if (path === "/api/v1/rider/status") return route.fulfill({json:{
      connection:{...config, mode:"device", configured:true},
      control:{server_time:Date.now()/1000, safety:{
        state:"DISARMED",last_seq:-1,generation:"current",simulated:false,stale:false,
        hardware_ready:true,moving:false,ready:true,panel_control:{version:1}}},
      telemetry:{camera:{activity:{on:preview}}},
      settings:{revision:1,control_modes:{analog_hold_version:1,in_place_turn_version:1,
        hold_timeout_ms:500,hold_renewal_ms:150,request_ttl_ms:500}},
    }});
    if (path === "/api/v1/rider/goal/s2_camera_preview") {
      preview = req.postDataJSON().enabled;
      return route.fulfill({json:{ok:true}});
    }
    if (path === "/api/v1/rider/camera/raw" && preview) {
      if (!freeze) seq++;
      return route.fulfill({body:badJpeg ? jpeg.subarray(0, 4) : jpeg, contentType:"image/jpeg", headers:{
        "X-Rider-Source":"pi-camera", "X-Rider-Placeholder":"false", "X-Rider-Stale":"false",
        "X-Rider-Camera-Session":"fixture", "X-Rider-Sequence":String(seq),
        "X-Rider-Frame-Id":"fixture-"+seq, "X-Rider-Frame-Age-Ms":"10",
        "X-Rider-Frame-Age-Source":"capture", "X-Rider-Transport-Epoch":"1",
        "X-Rider-Pipeline-Revision":"1",
      }});
    }
    if (path !== "/api/v1/rider/control") return route.abort();
    const c = req.postDataJSON();
    calls.push(c);
    if (delayed && c.action === "arm") await armWait;
    if (race && c.mode === "hold" && c.seq === 5) {
      rejected = c;
      inFlight.resolve();
      await released.promise;
      return route.fulfill({ status:409, json:{ detail:{code:"stale_sequence",details:{
        ack:{request_id:c.request_id,source:c.source,action:c.action,panel_id:c.panel_id,
          command_generation:c.generation,generation:c.generation,seq:c.seq,accepted:false,
          reason:"stale_sequence",status:"rejected"},
      }}}});
    }
    if (race && c.mode === "release") released.resolve();
    const stop = c.action === "stop";
    return route.fulfill({json:{confirmed:true,pending:false,ack:{
      request_id:c.request_id,source:c.source,action:c.action,command_generation:c.generation,
      generation:"current",seq:c.seq,accepted:true,status:"executed",panel_id:c.panel_id,
      physical_completion:"unverified",
    },safety:{state:stop?"DISARMED":"ARMED",generation:"current",execution_context:"panel",
      owner:"manual",arming_mode:"operator",can_move:!stop,panel_control:{holder:c.panel_id}}}});
  });
  if (apk) {
    await page.addInitScript({content:outputFiles[0].text});
    await page.goto(origin+"/xr?quest=1");
    await page.locator('[data-xr-input="touch"][data-xr-state="window"]').waitFor();
    assert.equal(await page.getByRole("button", {name:"Loona · otwórz kamerę"}).count(), 1);
    await page.evaluate(() => localStorage.setItem("venom.xr.last.v1", "Rider-Pi · kamera · mock hold: 20"));
  } else {
    await page.goto(origin+"/xr?rider=live");
    await page.evaluate(() => localStorage.setItem("venom.xr.last.v1", "Rider-Pi · kamera · mock hold: 20"));
    await page.addScriptTag({content:outputFiles[0].text});
    await page.waitForFunction(()=>window.samples.some(s=>s.target==="rider-live"));
    assert.equal(await page.locator("[data-rider-quest] button").count(), 1);
    assert.equal(await page.getByRole("button", {name:"Rider-Pi · wejdź do VR", exact:true}).count(), 1);
    if (usb) {
      await page.evaluate(() => { location.hash = "usb-keys"; });
      await page.getByText(/sterowanie klawiaturą PC/).waitFor();
      assert.equal(await page.getByText(/oba boczne chwyty/).count(),0);
    }
    // A Quest tab can regain focus with no focus/visibilitychange event.
    await page.evaluate(() => {
      window.focusBefore = document.hasFocus();
      document.hasFocus = () => !window.focusBefore;
    });
    await page.waitForFunction(() => window.samples.some(s => s.stage === "rider-visible" &&
      s.focus !== window.focusBefore && s.visible && s.target === "rider-live"));
    await page.evaluate(() => { delete document.hasFocus; });
    await page.waitForFunction(() => window.samples.some(s => s.stage === "rider-visible" &&
      s.focus === window.focusBefore));
  }
  assert.equal(await page.evaluate(() => window.samples.some(s => s.stage === "request")), false);
  assert.equal(await page.getByText(/mock hold|symulacji|DemoPi|Loony/).count(),0);
  assert.equal(await page.locator("[data-rider-live]").isEnabled(),native);
  assert.equal(calls.length,0);
  assert.equal(preview,false);
  if (!native) {
    await page.evaluate(() => localStorage.setItem("venom.xr.last.v1", "Rider-Pi · PC · poprzedni wynik"));
    await page.goto(origin+"/xr");
    await page.addScriptTag({content:outputFiles[0].text});
    await page.locator("[data-rider-live]:enabled").waitFor();
    for (const robot of ["Rider-Pi", "Loona"]) {
      assert(await page.getByRole("button", {name:robot + " · panel sterowania", exact:true}).isEnabled());
    }
    const previous = page.getByText("Rider-Pi · PC · poprzedni wynik", {exact:true});
    await previous.waitFor({state:"attached"});
    assert.equal(await previous.isVisible(), false);
    await page.getByText("Ostatnia sesja XR", {exact:true}).click();
    assert(await previous.isVisible());
    assert.equal(await page.locator('[data-xr-mode="physical"]').getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('input[type="checkbox"], [data-rider-demo]').count(), 0);
    await page.locator('[data-xr-mode="simulation"]').click();
    assert.equal(await page.locator("[data-rider-live]").count(), 0);
    await page.getByRole("button", {name:/Tor treningowy/}).click();
    await page.getByRole("button", {name:/Test Touch na HUD/}).click();
    await page.locator('[data-xr-mode="physical"]').click();
    assert.equal(await page.locator("[data-rider-demo]").count(), 0);
    assert.deepEqual(calls, []);
    assert.equal(preview, false);
    assert.equal(await page.getByText(/mock hold/).count(),0);
  }
  const sight = page.locator("[data-xr-sight]");
  if (native) assert.equal(await sight.count(), 0);
  else {
    assert.equal(await sight.inputValue(), "camera");
    if (direct) await sight.selectOption("direct");
  }
  jpeg = Buffer.from(await page.evaluate(()=>document.createElement("canvas")
    .toDataURL("image/jpeg").split(",")[1]),"base64");
  if (native && !usb) await page.evaluate(() => {
    const original = XRSession.prototype.requestAnimationFrame;
    const until = performance.now() + 2100;
    XRSession.prototype.requestAnimationFrame = function(callback) {
      const session = this;
      function frame(time, value) {
        if (performance.now() < until) original.call(session, frame);
        else callback(time, value);
      }
      return original.call(session, frame);
    };
  });
  assert.deepEqual(visionSources, []);
  const withVision = !usb && native && !process.argv.includes("--trace-course");
  if (withVision) await page.locator("[data-xr-vision]").selectOption("on");
  await page.locator("[data-rider-live]").click();
  if (native) {
    await page.locator('[data-xr-state="immersive"][data-xr-input="' + (usb ? "usb" : "touch") + '"]').waitFor();
  }
  assert.equal(await page.locator("[data-rider-arm]").count(), 0);
  const gate = page.locator("[data-xr-gate]");
  if (usb) {
    // All HTTP requests intercepted above. Use no external ADB or camera.
    const cdp = await page.context().newCDPSession(page);
    let previousKey = 0, maxGap = 0;
    const key = async (code, ms) => {
      const start = Date.now();
      do {
        const sent = Date.now();
        if (previousKey) maxGap = Math.max(maxGap, sent - previousKey);
        previousKey = sent;
        for (const type of ["rawKeyDown", "keyUp"])
          await cdp.send("Input.dispatchKeyEvent", { type, code, key: code });
        await page.waitForTimeout(25);
      } while (Date.now() - start < ms);
    };
    await gate.filter({hasText:"USB"}).waitFor();
    // The USB banner can precede both the first decoded frame and panel readiness.
    // Keep neutral samples flowing until the USB panel explicitly asks for Space.
    const deadline = Date.now() + 5000;
    do {
      await key("F13", 75);
    } while (Date.now() < deadline && !(await gate.textContent()).includes("przytrzymaj SPACJĘ"));
    assert.match(await gate.textContent(), /przytrzymaj SPACJĘ/, "USB preview ready");
    assert.equal(calls.length, 0);
    await key("Space", 950);
    await key("F13", 240);
    assert.equal(calls[0]?.action, "arm", JSON.stringify({ maxGap, gate: await gate.textContent() }));
    for (const [code, axis, sign] of [
      ["ArrowUp", "vx", 1], ["ArrowDown", "vx", -1],
      ["ArrowLeft", "yaw", -1], ["ArrowRight", "yaw", 1],
    ]) {
      const before = calls.length;
      await key(code, 530);
      await key("F13", 200);
      const pulse = calls.slice(before);
      const speeds = pulse.filter(c => c.mode === "hold").map(c => c.analog[axis] * sign);
      assert(speeds.length && speeds.every(v => v > 0 && v <= 0.45 * 0.25));
      assert(Math.abs(Math.max(...speeds) - 0.45 * 0.25) < 1e-6);
      assert.equal(pulse.at(-1)?.mode, "release", JSON.stringify({
        code, maxGap, actions: pulse.map(c => c.mode || c.action), gate: await gate.textContent(),
      }));
      assert.equal(pulse.filter(c => c.mode === "release").length, 1);
    }
    // Losing the neutral stream alone must disarm and end WebXR.
  } else {
    if (native) {
      await gate.filter({hasText:"Quest nie odświeża sceny VR"}).waitFor();
      assert.equal(calls.length, 0);
    }
    await gate.filter({hasText:"Gotowy"}).waitFor();
    assert.equal(await page.getByText(/tylko w symulacji/).count(),0);
    if (native) {
      // The first recovered frame after the intentional stall can precede
      // shader compilation. Wait for continuous neutral input before pressing gas.
      await page.waitForFunction(() => {
        const ready = document.querySelector("[data-xr-gate]")?.textContent.includes("Gotowy");
        const now = performance.now();
        if (!ready || now - window.lastPoll > 200) window.readySince = undefined;
        window.lastPoll = now;
        if (ready) window.readySince ??= now;
        return now - window.readySince >= 400;
      });
      if (withVision) assert.equal(visionSources[0], "rider");
      const entries = await page.evaluate(()=>window.samples.filter(s=>s.stage));
      assert(entries.every(s=>validEntry(s) && (apk || s.target==="rider-live")));
      assert(entries.some(s=>s.stage==="granted"));
      assert(!entries.some(s=>s.stage==="camera"));
    }
    // No motor request from preview, grip buttons, gas alone or braking.
    for (const key of ["e","o","u"]) await page.keyboard.down(key);
    await gate.filter({hasText:native ? "Wychyl drążek, aby ruszyć" : "Wybierz kierunek W/S lub ←/→"}).waitFor().catch(async error => {
      console.error("Throttle input", { gate: await gate.textContent(), frames: seq, errors,
        sample: await page.evaluate(() => window.samples.at(-1)) });
      throw error;
    });
    await page.waitForTimeout(800);
    await page.keyboard.down("q");
    await page.keyboard.down("w");
    await gate.filter({hasText:"hamulec"}).waitFor();
    await page.keyboard.up("q");
    await page.waitForTimeout(250);
    assert.deepEqual(calls, []);
    for (const key of ["e","o","u","w"]) await page.keyboard.up(key);
    await gate.filter({hasText:"Gotowy"}).waitFor();
    if (!delayed) await page.keyboard.down("u");
    await page.keyboard.down("w");
    if (delayed) {
      // A gesture released before the ARM reply must never become a queued move.
      await page.waitForFunction(() => document.querySelector("[data-xr-gate]")?.textContent.includes("Łączenie z napędem"));
      await page.keyboard.up("w");
      await page.waitForTimeout(70);
      resumeArm();
      await gate.filter({hasText:"Gotowy"}).waitFor();
      assert.deepEqual(calls.map(c=>c.action), ["arm"]);
      await page.keyboard.down("u");
      await page.keyboard.down("w");
    }
    await gate.filter({hasText:"Pi potwierdził polecenie"}).waitFor({timeout:3000});
    assert.equal(calls[0].action,"arm");
    if (race) {
      await Promise.race([inFlight.promise, page.waitForTimeout(1800)]);
      assert.equal(rejected?.seq, 5);
    } else await page.waitForTimeout(320);
    assert(calls.some(c=>c.mode==="hold" && c.analog.vx===0.25));
    await page.keyboard.down("q");
    await page.waitForTimeout(260);
    if (race) assert.equal(calls.at(-1).seq, 6);
    assert.equal(calls.at(-1).mode,"release");
    await page.keyboard.up("q");
    await page.waitForTimeout(300);
    assert.equal(calls.at(-1).mode,"release");
    await page.keyboard.up("u");
    await page.keyboard.up("w");
    await gate.filter({hasText:"Gotowy"}).waitFor();
    // Check actual /control payloads. The HUD can acknowledge an earlier hold.
    const waitSpeed = async (axis, target) => {
      for (let i = 0; i < 80; i++) {
        const c = calls.at(-1);
        if (c?.mode === "hold" && Math.abs(c.analog[axis] - target) < 1e-6) return;
        await page.waitForTimeout(25);
      }
      assert.fail(JSON.stringify({axis, target, recent:calls.slice(-4), gate:await gate.textContent()}));
    };
    for (const [key, axis, sign] of [["w","vx",1],["s","vx",-1],["ArrowRight","yaw",1]]) {
      const checkpoint = calls.length;
      await page.keyboard.down(key);
      await waitSpeed(axis, sign * 0.15);
      await page.keyboard.down("u");
      await waitSpeed(axis, sign * 0.25);
      await page.keyboard.up("u");
      await waitSpeed(axis, sign * 0.15);
      const during = calls.slice(checkpoint);
      assert(during.every(c => c.mode === "hold" && c.analog[axis] * sign > 0 &&
        c.analog[axis] * sign <= 0.25), "boost changes must never interrupt the gesture");
      // A centered stick stops immediately even with the trigger held.
      await page.keyboard.down("u");
      await waitSpeed(axis, sign * 0.25);
      await page.keyboard.up(key);
      await page.waitForTimeout(250);
      assert.equal(calls.at(-1).mode,"release");
      await page.keyboard.up("u");
      await gate.filter({hasText:"Gotowy"}).waitFor();
    }
    await page.keyboard.down("Shift");
    await page.keyboard.down("u");
    await page.keyboard.down("s");
    await waitSpeed("vx", -0.25 * 0.8 * (0.5 - 0.16) / 0.84);
    await page.keyboard.up("s");
    await page.keyboard.up("u");
    await page.keyboard.up("Shift");
    await gate.filter({hasText:"Gotowy"}).waitFor();
    assert.equal(calls.at(-1).mode,"release");
    await page.keyboard.down("u");
    await page.keyboard.down("ArrowLeft");
    await page.waitForTimeout(380);
    assert(calls.some(c=>c.mode==="hold" && c.analog.yaw===-0.25));
    freeze = true;
    const beforeFreeze = calls.length;
    await page.waitForTimeout(750);
    if (direct) {
      await gate.filter({hasText:"Brak obrazu"}).waitFor();
      const during = calls.slice(beforeFreeze);
      assert(during.length >= 3 && during.every(c => c.mode === "hold" && c.analog.yaw === -0.25));
      await page.keyboard.down("q");
      await page.waitForTimeout(170);
      assert.equal(calls.at(-1).mode, "release");
      await page.keyboard.up("q");
      await page.waitForTimeout(230);
      assert.equal(calls.at(-1).mode, "release");
      await page.keyboard.up("ArrowLeft");
      await page.keyboard.up("u");
      await gate.filter({hasText:"Gotowy"}).waitFor();
      await page.keyboard.down("u");
      await page.keyboard.down("w");
      await gate.filter({hasText:"Pi potwierdził polecenie"}).waitFor();
      await waitSpeed("vx", 0.25);
      badJpeg = true;
      freeze = false;
      const beforeCorruption = calls.length;
      await page.waitForTimeout(500);
      assert(calls.length > beforeCorruption && calls.slice(beforeCorruption).every(c => c.mode === "hold"));
      assert.match(await gate.innerText(), /Brak obrazu/);
      badJpeg = false;
      await page.waitForFunction(() => !document.querySelector("[data-xr-gate]").textContent.includes("Brak obrazu"));
      await page.keyboard.press("b", {delay:120});
      await page.waitForTimeout(180);
    }
    assert.equal(calls.at(-1).action,"stop");
    assert.equal(preview,false);
    await page.keyboard.press(native ? "x" : "Escape", {delay:180});
  }
  await page.waitForFunction(()=>window.samples.some(s=>s.event==="end"));
  const samples = await page.evaluate(() => window.samples.filter(s=>s.riderAck));
  for (const {emulated, ...item} of samples) assert(valid(item), JSON.stringify(item));
  const {emulated,...end} = await page.evaluate(()=>window.samples.find(s=>s.event==="end"));
  assert.equal(!!end.usbKeys, usb);
  assert(end.riderVideo.shown > 0 && end.riderVideo.decoded >= end.riderVideo.shown);
  assert(!valid({...end,riderVideo:{decoded:1,ticks:1,shown:2}}));
  const {riderVideo, ...legacy} = end;
  assert(valid(legacy));
  assert(!!emulated === !native && valid(end) && end.video && end.combined && !end.training, JSON.stringify(end));
  // A hold still in flight at STOP is deliberately excluded from the final ACKs.
  const sent = calls.filter(c=>c.mode==="hold" && c !== rejected).length;
  assert(end.riderHolds <= sent && end.riderHolds >= sent - 1);
  const stored = await page.evaluate(()=>localStorage.getItem("venom.xr.rider.quest.v1"));
  const general = await page.evaluate(()=>localStorage.getItem("venom.xr.last.v1"));
  if (native) {
    assert(stored.includes(end.riderAck.panel) && stored.includes("Rider-Pi · WebXR"));
    assert(general.includes("mock hold: 20"));
  } else {
    assert.equal(stored,null);
    assert(general.includes(end.riderAck.panel) && general.includes("Rider-Pi · PC"));
  }
  assert.equal(calls.filter(c=>c.action==="arm").length, 1);
  assert.equal(end.riderAck.arm, 1);
  assert.equal(end.riderAck.stop, 1);
  assert(end.riderAck.hold.left > 0 && end.riderAck.hold.forward > 0);
  assert(end.riderAck.hold.backward > 0 && end.riderAck.hold.right > 0);
  assert(!valid({...end,riderHolds:0}));
  assert(!valid({...end,riderAck:{...end.riderAck,panel:"not-a-panel"}}));
  assert.deepEqual(errors,[]);
  if (process.argv.includes("--trace-course")) console.log("COURSE " + JSON.stringify(calls));
  console.log({mock:true,native,ack:end.riderAck,frames:end.frames,holds:end.riderHolds,stopped:true});
} finally {
  await browser.close();
}
