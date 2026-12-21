// Run from the XR repo next to Rider. No host configuration or hardware client.
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { valid } from "../../web-next/records.mjs";

const { outputFiles } = await build({
  stdin: { contents: `
    import { createRoot } from "react-dom/client";
    import App from "./web-next/panel";
    window.samples=[];
    createRoot(document.querySelector("main")).render(
      <App saveAction={async item=>window.samples.push(item)}/>);
  `, loader: "tsx", resolveDir: process.cwd() },
  nodePaths: ["build/qa/node_modules"], bundle: true, jsx: "automatic", write: false,
  define: {"process.env.NODE_ENV": '"production"'},
});
const fixture = spawn(resolve("../../.venv/bin/python"), ["tests/xr_demo_server.py","--port","0"], {
  cwd: "../venom-module-rider", env: {...process.env, ENV_FILE: "/dev/null", NO_COLOR: "1"},
});
let browser;
try {
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("DemoPi startup timeout")), 20000);
    fixture.on("error", reject);
    fixture.on("exit", () => {clearTimeout(timer); reject(new Error("DemoPi exited"));});
    fixture.stderr.on("data", data => {
      const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
      else if (!String(data).startsWith("INFO:")) console.error(String(data));
    });
  });
  browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  for (const scenario of ["course", "network", "control"]) {
    const page = await browser.newPage({serviceWorkers:"block", viewport:{width:640,height:480}});
    const calls = [], errors = [], frames = new Set();
    let lose = false, previewClosed = false;
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && url.pathname === "/xr")
        return route.fulfill({ contentType:"text/html", body:"<main></main>" });
      if (url.origin !== origin || !url.pathname.startsWith("/api/v1/rider/")) {
        errors.push(url.pathname);
        return route.abort();
      }
      if (!url.pathname.endsWith("/config")) assert(request.headers()["x-rider-demo-session"]);
      if (lose && scenario === "network" && url.pathname.endsWith("/camera/raw")) return route.abort();
      if (lose && scenario === "control" && url.pathname.endsWith("/control") &&
          request.postDataJSON().mode === "hold") return route.abort();
      return route.continue();
    });
    page.on("response", async res => {
      try {
        if (!res.ok()) errors.push(new URL(res.url()).pathname + " " + res.status() + " " + await res.text());
        if (res.url().endsWith("/goal/s2_camera_preview") && res.ok() &&
            res.request().postDataJSON().enabled === false) previewClosed = true;
        if (res.url().endsWith("/camera/raw")) frames.add(res.headers()["x-rider-frame-id"]);
        if (res.url().endsWith("/control")) {
          const req = res.request().postDataJSON();
          const json = await res.json(), reply = json.data ?? json;
          if (!reply.confirmed || !reply.ack?.accepted || reply.ack.request_id !== req.request_id)
            errors.push("unconfirmed " + req.action);
          calls.push(req);
        }
      } catch (e) { errors.push(String(e)); }
    });
    await page.goto(origin+"/xr");
    await page.addScriptTag({content:outputFiles[0].text});
    page.setDefaultTimeout(7500);
    const gate = page.locator("[data-xr-gate]");
    const until = async (predicate, label) => {
      for (let i=0;i<150;i++) {
        if (predicate()) return;
        await delay(30);
      }
      assert.fail(JSON.stringify({scenario,label,errors,gate:await gate.allTextContents(),
        frames:frames.size, recent:calls.slice(-3).map(c=>[c.action,c.mode,c.direction,c.analog])}));
    };
    const ready = async () => {
      // Wait until the XR loop has consumed key-up, even if an old ready
      // label is still visible just after a focus change.
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      try { await gate.filter({hasText:"Gotowy"}).waitFor(); }
      catch (error) {
        throw new Error(JSON.stringify({scenario, gate:await gate.allTextContents(),
          errors, frames:frames.size, recent:calls.slice(-4).map(c=>[c.action,c.mode,c.direction,c.analog])}), {cause:error});
      }
    };
    const down = async (...keys) => {for (const k of keys) await page.keyboard.down(k);};
    const up = async (...keys) => {for (const k of keys) await page.keyboard.up(k);};
    const count = mode => calls.filter(c => c.mode === mode).length;
    const drive = async (keys, vx, yaw) => {
      await ready();
      const start = calls.length;
      await down("u", ...keys);
      await until(() => calls.slice(start).some(c => c.mode === "hold" &&
        Math.sign(c.analog.vx) === vx && Math.sign(c.analog.yaw) === yaw &&
        (vx || c.turn_mode === "in_place")), keys);
    };
    const release = async (keys, key) => {
      const before = count("release");
      if (key) await down(key); else await up(...keys);
      await until(() => count("release") > before, "release " + key);
      if (key) {
        await up(key);
        const holds = count("hold");
        await delay(400);
        assert.equal(count("hold"), holds, "no automatic resume");
      }
      await up(...keys,"u");
      await ready();
    };
    assert.equal(calls.length, 0);
    await page.locator('[data-xr-mode="simulation"]').click();
    await page.locator("[data-rider-demo]").click();
    await until(()=>calls.some(c=>c.action==="arm"),"Demo arm");
    if (scenario === "course") {
      for (const [keys, vx, yaw, fault] of [
        [["w"],1,0,"q"], [["s"],-1,0], [["w","a"],1,-1,"1"], [["w","d"],1,1,"2"],
        [["s","a"],-1,-1,"3"], [["s","d"],-1,1], [["ArrowLeft"],0,-1], [["ArrowRight"],0,1],
        [["Shift","w"],1,0],
      ]) {
        await drive(keys,vx,yaw);
        if (keys.includes("Shift")) assert(calls.at(-1).analog.vx < 0.5);
        await release(keys,fault);
      }
      await drive(["w","d","ArrowLeft"],1,1);
      const n = count("hold");
      await until(()=>count("hold") >= n+3,"renew");
      const released = count("release");
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await until(() => count("release") > released, "focus loss");
      await up("w","d","ArrowLeft","u");
      await drive(["w"],1,0);
      await page.keyboard.press("b");
    } else {
      await drive(["w"],1,0);
      lose = true;
    }
    await until(()=>calls.some(c=>c.action==="stop"),"terminal stop");
    await until(()=>previewClosed,"preview close");
    await delay(350);
    assert.equal(calls.at(-1).action, "stop");
    await page.keyboard.press("Escape");
    await page.waitForFunction(()=>window.samples.some(s=>s.event==="end"));
    const { emulated, ...end } = await page.evaluate(()=>window.samples.find(s=>s.event==="end"));
    assert(emulated && valid(end) && !end.video && !end.combined, JSON.stringify(end));
    assert(end.training?.robot==="rider" && end.training.joint > 0);
    if (scenario === "course") assert(end.training.dual > 0);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({scenario, frames:frames.size, joint:end.training.joint,
      dual:end.training.dual, hold:count("hold"),release:count("release"),stop:true}));
    if (scenario === "course" && process.argv.includes("--trace-course"))
      console.log("COURSE " + JSON.stringify(calls));
    await page.close();
  }
} finally {
  await browser?.close();
  if (fixture.exitCode===null && fixture.kill()) await once(fixture,"exit");
}
