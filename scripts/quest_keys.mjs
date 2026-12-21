// Windows, Node 22+. Only the foreground desktop pad supplies physical input.
// No command scenarios, external listeners or automatic arm on entry.
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const [serial, mode] = process.argv.slice(2);
if (!serial || (mode && mode !== "--preview")) throw Error("quest_keys.mjs SERIAL [--preview]");
const url = "http://127.0.0.1:3300/xr?rider=live";
const adb = (...args) => execFileSync(join(process.env.LOCALAPPDATA,
  "Android/Sdk/platform-tools/adb.exe"), ["-s", serial, ...args],
  { windowsHide: true, encoding: "utf8", timeout: 3500 }).trim();

function inspect() {
  const panel = document.querySelector("[data-rider-quest]");
  const b = panel?.querySelector("button"), r = b?.getBoundingClientRect();
  const x = r?.x + r?.width / 2, y = r?.y + r?.height / 2;
  return { url: location.href, visible: !document.hidden, focus: document.hasFocus(),
    gate: panel?.querySelector("[data-xr-gate]")?.innerText,
    alert: panel?.querySelector("[role=alert]")?.innerText,
    preview: b?.hasAttribute("data-rider-live"),
    exit: b?.innerText.startsWith("Wyjdź"),
    usable: b && !b.disabled && document.elementFromPoint(x, y) === b, x, y };
}

async function connect(port, poll, show) {
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list",
    {signal: AbortSignal.timeout(2500)})).json();
  const [tab, duplicate] = tabs.filter(t => t.type === "page" &&
    (t.url === url || t.url === url + "#usb-keys"));
  if (!tab || duplicate) throw Error("Wymagana jedna karta Questa " + url);
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  const connected = new Promise((ok, fail) => {
    ws.onopen = ok;
    ws.onerror = () => fail(Error("Brak połączenia USB"));
    AbortSignal.timeout(2000).onabort = () => fail(Error("Timeout USB"));
  });
  let id = 0, entered = false;
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const current = ++id;
      const timer = setTimeout(() => reject(Error("Brak odpowiedzi Questa")), 900);
      ws.onmessage = ({ data }) => {
        const msg = JSON.parse(data);
        if (msg.id !== current) return;
        clearTimeout(timer);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      };
      ws.send(JSON.stringify({ id: current, method, params }));
    });
  }
  const read = async f => (await send("Runtime.evaluate", {
    expression: "(" + f.toString() + ")()", returnByValue: true,
  })).result.value;
  async function click({ x, y }) {
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  async function keyboard(code) {
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", { type, code, key: code });
  }
  try {
    await connected;
    await send("Page.bringToFront");
    await sleep(850);
    if (!(await read(inspect))?.preview) throw Error("Zamknij poprzednią sesję XR");
    await send("Page.navigate", { url: url + "#usb-keys" });
    await sleep(350);
    await send("Page.bringToFront");
    await sleep(500);
    await read(() => document.querySelector("[data-rider-quest] button")?.scrollIntoView({block:"center"}));
    await sleep(300);
    let s = await read(inspect);
    for (let i = 0; i < 6 && (!s?.focus || !s.usable); i++) {
      await sleep(140);
      s = await read(inspect);
    }
    if (s.url !== url + "#usb-keys" || !s.visible || !s.focus || !s.preview || !s.usable)
      throw Error("Podgląd Questa niedostępny");
    if (poll() !== "F13") throw Error("Puść klawisze przed rozpoczęciem");
    await click(s);
    entered = true;
    const start = Date.now();
    let next = 0, active = false;
    while (Date.now() - start < (mode ? 8900 : 60000)) {
      const code = poll();
      if (!code) break;
      if (Date.now() >= next) {
        s = await read(inspect);
        if (!s?.visible || s.url !== url + "#usb-keys" || (active && !s.gate))
          throw Error("Sesja zakończona · sprawdź stan Questa i postój Ridera");
        if (active && s.alert?.startsWith("STOP")) throw Error(s.alert);
        if (s.gate?.startsWith("USB")) active = true;
        if (!active && Date.now() - start > 4500) throw Error(s.alert || "Brak sesji USB w WebXR");
        show(s.alert || s.gate || "Otwieram WebXR…");
        next = Date.now() + 120;
      }
      if (active) {
        const fresh = poll();
        if (!fresh) break;
        await keyboard(fresh);
      }
      await sleep(23);
    }
  } finally {
    try {
      if (ws.readyState === 1) {
        const s = await read(inspect);
        if (s?.url === url + "#usb-keys") {
          if (entered && s.exit) {
            await keyboard("KeyB");
            // WebXR ends before camera teardown and final telemetry finish.
            // Wait for the preview screen instead of clicking Exit a second time.
            for (let i = 0; i < 50; i++) {
              await sleep(140);
              const end = await read(inspect);
              if (end?.preview) break;
              if (i === 49) throw Error("Nie potwierdzono zamknięcia sesji USB");
            }
          }
          await send("Page.navigate", { url });
        }
      }
    } finally { ws.close(); }
  }
}

async function session(poll, show) {
  if (adb("shell", "getprop", "ro.product.model") !== "Quest 3")
    throw Error("Wymagany Quest 3");
  if (!adb("reverse", "--list").includes("tcp:3300 tcp:3300"))
    throw Error("Brak adb reverse tcp:3300 tcp:3300");
  adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
  const port = adb("forward", "tcp:0", "localabstract:chrome_devtools_remote");
  try { await connect(port, poll, show); }
  finally { adb("forward", "--remove", "tcp:" + port); }
}

if (mode === "--preview") {
  await session(() => "F13", console.log);
} else {
  const ui = spawn("python.exe", ["-X", "utf8", "-u",
    fileURLToPath(new URL("./quest_keys.py", import.meta.url))], {windowsHide:true});
  let busy = false, sample, cancelled = false;
  const show = message => {
    if (ui.stdin.writable) ui.stdin.write(JSON.stringify(message) + "\n");
  };
  ui.stdin.on("error", () => { cancelled = true; });
  const lines = createInterface({input: ui.stdout});
  lines.on("close", () => { cancelled = true; });
  lines.on("line", line => {
    const {code, at} = JSON.parse(line);
    if (code === "start" && !busy) {
      busy = true;
      cancelled = false;
      sample = undefined;
      // Wait for the first neutral desktop sample before entering WebXR.
      setImmediate(async () => {
        let message = "Koniec sesji · sprawdź postój Ridera";
        try {
          await session(() => {
            if (cancelled || !sample || Date.now() < sample.at || Date.now() - sample.at > 95) return null;
            return sample.code;
          }, show);
        } catch (e) { message = e.message; }
        busy = false;
        show({end:message});
      });
    } else if (busy) {
      if (!code) cancelled = true;
      sample = {code, at};
    }
  });
}
