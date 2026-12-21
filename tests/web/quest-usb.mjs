// Opt-in Quest 3 bench test. Run on the Venom host with its local XR log.
import { execFileSync, fork, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const url = "http://127.0.0.1:3300/xr?training=1";
const adb = process.env.ADB || "adb";
const serial = process.env.ANDROID_SERIAL;
const args = ["-s", serial];
function run(...cmd) {
  return execFileSync(adb, [...args, ...cmd], {
    timeout: 16000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function power() {
  const text = run("shell", "dumpsys vrpowermanager");
  return {
    proximity: /^Virtual proximity state: (\w+)/m.exec(text)?.[1],
    state: /^State: (\w+)/m.exec(text)?.[1],
  };
}

// The timer runs on the headset. EOF also restores normal sensing if the
// controlling process exits. Never take over another developer's override.
const guard = `set -e
dumpsys vrpowermanager | grep '^Virtual proximity state: DISABLED$'
cleanup() {
  am broadcast -a com.oculus.vrpowermanager.automation_disable
}
trap cleanup EXIT
trap 'exit 1' HUP TERM INT
am broadcast -a com.oculus.vrpowermanager.prox_close
echo guard-ready
read -t 185 finish || true`;

async function withHeadset(test) {
  const child = spawn(adb, [...args, "shell", "-T", guard], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stdin.on("error", () => {}); // EOF when the device timer has fired.
  const closed = once(child, "close");
  let interrupted = false;
  const stop = () => { interrupted = true; child.stdin.end(); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  function active() {
    if (interrupted || child.exitCode !== null || child.signalCode)
      throw Error("Przerwano tryb testowy");
    const { proximity, state } = power();
    return proximity === "CLOSE" && state === "HEADSET_MOUNTED";
  }
  try {
    for (let i = 0; i < 12; i++) {
      await sleep(500);
      if (output.includes("guard-ready") && active()) return await test(active);
      if (child.exitCode !== null) break;
    }
    throw Error("Quest nie potwierdził trybu testowego");
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    child.stdin.end("finish\n");
    const timer = setTimeout(() => child.kill(), 6000);
    try { await closed; } finally { clearTimeout(timer); }
    if (output.includes("guard-ready") && power().proximity === "CLOSE")
      run("shell", "am broadcast -a com.oculus.vrpowermanager.automation_disable");
    if (power().proximity !== "DISABLED")
      throw Error("Brak potwierdzenia wyłączenia trybu testowego");
    console.log("Virtual proximity state: DISABLED");
  }
}

// An old foreground tab can still write until Browser opens the new URL.
// Ignore its tail only before start. Reject competing data from start onward.
export function sessionRows(text) {
  const logged = text.split("\n").slice(0, -1).filter(Boolean).map(JSON.parse)
    .filter((r) => r.emulated && r.trial?.auto);
  const index = logged.findIndex((r) => r.event === "start");
  if (index < 0) return [];
  const rows = logged.slice(index);
  if (rows.some((r) => !r.quest || r.id !== rows[0].id ||
      r.training?.robot !== "sim" || r.video))
    throw Error("Wymagana pojedyncza próba Quest na torze sim");
  return rows.sort((a, b) => a.seq - b.seq);
}

export function controllerStatus(text) {
  const result = {};
  for (const line of text.split("\n")) {
    if (!line.includes("Paired device:")) continue;
    const hand = /\bType:\s+(Left|Right),/.exec(line)?.[1];
    if (!hand) continue;
    const level = Number(/\bBattery:\s+(\d+)%/.exec(line)?.[1]);
    result[hand] = {
      battery: level <= 100 ? level : null,
      connection: /\bExternalStatus:\s+(\w+)/.exec(line)?.[1] ?? null,
      tracking: /\bTrackingStatus:\s+(\w+)/.exec(line)?.[1] ?? null,
    };
  }
  return result;
}

function checkFocus() {
  const focus = run("shell", "dumpsys window | grep mCurrentFocus");
  if (focus.includes("com.oculus.guardian"))
    throw Error("Guardian przejął fokus. Start WebXR wstrzymany.");
  return focus.includes("com.oculus.browser");
}

async function measure(active, entryOffset) {
  // Let Quest Browser resume suspended tabs before marking our start.
  await sleep(6000);
  if (!active()) throw Error("Gogle zasnęły przed testem");
  if (process.argv.includes("--relay")) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(1000);
      samples.push(controllerStatus(run("shell", "dumpsys OVRRemoteService | grep 'Paired device:' || true")));
    }
    console.log("Quest Touch USB", JSON.stringify(samples));
    checkFocus();
  }
  const native = process.argv.includes("--native");
  const since = new Date().toISOString().slice(0, 19) + "Z";
  const file = join(homedir(), ".local/state/venom-xr", since.slice(0, 10) + ".jsonl");
  const offset = await stat(file).then((s) => s.size, (e) => {
    if (e.code === "ENOENT") return 0;
    throw e;
  });
  const entries = file.replace(/\.jsonl$/, ".entry.jsonl");
  const mark = entryOffset;
  console.log("Quest USB", since);

  const stages = async () => (await readFile(entries).catch(e => {
    if (e.code === "ENOENT") return Buffer.alloc(0);
    throw e;
  })).subarray(mark).toString()
    .split("\n").slice(0, -1).filter(Boolean).map(JSON.parse).filter(r => r.quest && r.emulated);
  const ready = async () => (await stages()).some(r => r.stage === "ready" && r.visible && r.focus);
  if (process.argv.includes("--relay") || !native || !(await ready()))
    run("shell", "am start " + (native ? "" : "-W ") + "-a android.intent.action.VIEW -d '" + url +
      (native ? "&run=" + Date.now() + "#bench" : "#autotest=long") + "' -p com.oculus.browser");
  if (native) {
    for (let i=0; i<30; i++) {
      await sleep(1000);
      if (await ready()) break;
    }
    await sleep(500);
    const browserFocused = checkFocus();
    if (!(await ready()) || !browserFocused)
      throw Error("Brak aktywnej karty Quest Browser");
    run("shell", "input keyevent KEYCODE_F8");
  }
  const start = performance.now();
  let last = -1;
  while (performance.now() - start < 165000) {
    await sleep(3000);
    if (!active()) throw Error("Przerwano aktywność gogli");
    const data = await readFile(file).catch((e) => {
      if (e.code === "ENOENT") return Buffer.alloc(0);
      throw e;
    });
    if (native) {
      const events = await stages();
      console.log(events.map(r => r.stage + (r.error || "")).join(" "));
      if (events.some(r => ["rejected", "failed"].includes(r.stage)))
        throw Error("Brak zgody lub błąd WebXR");
    }
    const rows = sessionRows(data.subarray(offset).toString());
    if (!rows.length) {
      if (performance.now() - start > 24000) throw Error("Brak telemetrii z gogli");
      continue;
    }
    const row = rows.at(-1);
    if (row.elapsedMs - last > 15000 || last < 0 || row.event === "end") {
      last = row.elapsedMs;
      console.log(last, row.event, row.trial.passed, row.training.afterDual);
    }
    if (row.event !== "end") continue;
    if (native) {
      const events = (await stages()).filter(r => r.emulated);
      const id = events.find(r => r.stage === "request")?.id;
      if (!id || !["request","granted","bound","frame"].every(stage =>
        events.some(r => r.id === id && r.stage === stage)) ||
        row.trial.passed !== 8 || !row.training.afterDual || row.resume?.expired !== 0 ||
        !row.resume.replies || !rows.every((r,i) => r.seq === i+1))
        throw Error("Niepełna próba WebXR");
      console.log(JSON.stringify({training:row.training,resume:row.resume}));
      return;
    }
    // Run the same 120 s checks as 5G. Do not treat this as physical Touch.
    const report = spawnSync(process.execPath, [
      fileURLToPath(new URL("./readiness.mjs", import.meta.url)), since,
    ], { encoding: "utf8", timeout: 7000 });
    if (![0, 1].includes(report.status)) throw Error("Błąd raportu 5G");
    const { automatic, invalid } = JSON.parse(report.stdout);
    const result = automatic.at(-1);
    console.log(JSON.stringify({ result, invalid, training: row.training }));
    if (invalid || result?.at !== rows[0].received || result.missing.length)
      throw Error("Nie zaliczono testu 120 s");
    return;
  }
  throw Error("Upłynął czas testu");
}

// Keep the approved origin on the headset. Only replace the usual direct mapping.
export function mapping(text) {
  return text.split(/\r?\n/).map(line => line.trim().split(/\s+/))
    .find(parts => parts.at(-2) === "tcp:3300")?.at(-1);
}

async function withRelay(test) {
  const current = () => mapping(run("reverse", "--list"));
  const previous = current();
  if (previous && previous !== "tcp:3300") throw Error("Port USB 3300 jest zajęty");
  const relay = fork(fileURLToPath(new URL("./usb-relay.mjs", import.meta.url)), [], {
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  let destination;
  try {
    const [port] = await once(relay, "message", { signal: AbortSignal.timeout(6000) });
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Brak portu USB");
    await sleep(1500);
    if (current() !== previous) throw Error("Zmieniono mapowanie USB");
    destination = "tcp:" + port;
    run("reverse", ...(previous ? [] : ["--no-rebind"]), "tcp:3300", destination);
    // Keep stdin open until the HTTP response crosses the ADB reverse socket.
    const status = run("shell",
      "(printf 'GET /xr?training=1 HTTP/1.1\\r\\nHost: 127.0.0.1:3300\\r\\nConnection: close\\r\\n\\r\\n'; sleep 2) " +
      "| toybox nc -w 8 127.0.0.1 3300 | head -n 1");
    if (!/^HTTP\/1\.[01] 200\b/.test(status)) throw Error("Tor niedostępny z Questa po USB");
    console.log("Quest USB relay", status);
    return await test();
  } finally {
    relay.kill();
    if (destination && current() === destination) {
      if (previous) run("reverse", "tcp:3300", previous);
      else run("reverse", "--remove", "tcp:3300");
      if (current() !== previous) throw Error("Nie przywrócono mapowania USB");
      console.log("Quest USB restored");
    }
  }
}

export { run, withHeadset, checkFocus };

export function requireStandby() {
  if (!/^[a-zA-Z0-9_-]+$/.test(serial ?? "") ||
      run("shell", "getprop ro.product.model") !== "Quest 3" ||
      !/USB powered: true/.test(run("shell", "dumpsys battery")))
    throw Error("Wskaż Quest 3 po USB przez ANDROID_SERIAL");
  const before = power();
  if (before.proximity !== "DISABLED" || before.state !== "STANDBY")
    throw Error("Wymagany Quest w czuwaniu bez aktywnej automatyzacji");
}

async function main() {
  requireStandby();
  if (new Date(Date.now() + 200000).getUTCDate() !== new Date().getUTCDate())
    throw Error("Ponów po północy UTC, aby zachować jeden plik pomiarowy");
  const check = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
  await check.body?.cancel();
  if (!check.ok) throw Error("Brak panelu treningowego XR");
  const attempt = async () => {
    const entries = join(homedir(), ".local/state/venom-xr", new Date().toISOString().slice(0,10) + ".entry.jsonl");
    const mark = await stat(entries).then(s => s.size, () => 0);
    await withHeadset(active => measure(active, mark));
  };
  if (process.argv.includes("--relay")) return withRelay(attempt);
  const mapped = run("reverse", "--list").split(/\r?\n/)
    .some((line) => /\btcp:3300\s+tcp:3300$/.test(line));
  if (!mapped) run("reverse", "--no-rebind", "tcp:3300", "tcp:3300");
  try {
    await attempt();
  } finally {
    if (!mapped) run("reverse", "--remove", "tcp:3300");
  }
}

if (import.meta.main) main().catch((e) => {
  console.error(e.cmd ? "Błąd ADB. Sprawdź USB i stan vrpowermanager." : e.message);
  process.exitCode = 1;
});
