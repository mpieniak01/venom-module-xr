// Offline only. Combining test evidence never grants permission to drive.
import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { valid } from "../../web-next/records.mjs";

const positive = (n) => Number.isSafeInteger(n) && n > 0;
const reasons = {
  1: "obraz zatrzymany",
  2: "brak kontrolera",
  3: "brak połączenia",
  pause: "brak obrazu",
};
const held = (s) =>
  s?.phase === "active" && s.mode === 1000 && s.drive === "stop_sent" &&
  s.reserved === "reserved" && s.media === false && positive(s.generation);

function continuous(rows, report) {
  const end = rows.at(-1);
  return rows.length >= 4 && rows[0]?.event === "start" && end.event === "end" &&
    isDeepStrictEqual(end, report.end) && end.id === report.session &&
    rows.every(({ received, emulated, quest, ...item }, i) =>
      Date.parse(received) >= Date.parse(report.started) && emulated === true &&
      !quest && !item.training && !item.trial && valid(item) &&
      item.id === report.session && item.seq === i + 1 &&
      (!i || ["elapsedMs", "frames", "jointSamples", "dualStickSamples"].every(
        (field) => item[field] >= rows[i - 1][field])) &&
      (!i || i === rows.length - 1 || item.event === "sample")) &&
    rows.some((r) => r.event === "sample" && r.dualStickSamples > 0 &&
      r.dualStickSamples < end.dualStickSamples) &&
    end.elapsedMs >= 180000 && end.video && end.both && end.combined &&
    end.stop && end.movingWithVideo && end.dualStickSamples >= 2 &&
    end.dualStickSamples <= end.jointSamples && end.jointSamples <= end.frames &&
    end.width > 0 && end.height > 0;
}

export function assessPC(report, rows) {
  if (report?.phase !== "5P") return { missing: ["Brak raportu 5P"] };
  const missing = [];
  const m = report.metrics ?? {};
  if (report.ok !== true || report.blocked !== 0 || !positive(report.grants))
    missing.push("Brak zaliczonej próby emulatora z nadzorem");
  if (!(Number.isInteger(report.mediaHTTP) && report.mediaHTTP >= 200 && report.mediaHTTP < 300))
    missing.push(report.mediaHTTP === 409 ? "Kamera HTTP 409" : "Brak otwarcia kamery");
  if (!held(report.before) || !held(report.after) ||
      report.before.generation !== report.after.generation)
    missing.push("Brak tej samej rezerwacji z wysłanym STOP przed i po próbie");
  if (report.mediaHTTP === 409) return { missing };
  if (!continuous(rows, report))
    missing.push("Brak spójnej telemetrii 180 s z kamerą i oboma drążkami");
  if (!(Number.isFinite(m.durationMs) && m.durationMs >= 180000 &&
      positive(m.callbacks) && m.callbacks > 1 && positive(m.total) &&
      Number.isSafeInteger(m.dropped) && m.dropped >= 0 && m.total > m.dropped))
    missing.push("Brak pełnego pomiaru obrazu przez 180 s");
  if (!(positive(m.cycles) && m.cycles >= 2 && m.movingCycles === m.cycles &&
      m.brakedCycles === m.cycles && m.lockedCycles === m.cycles))
    missing.push("Niepełne cykle ruchu, hamowania i blokady ponownego startu");
  if (!["gas", "brake", "leftStick", "rightStick"].every((key) => {
    const control = m.controls?.[key];
    return positive(m.cycles) && control?.press?.n === m.cycles &&
      control.release?.n === m.cycles && control.missed === 0 &&
      control.fresh === 2 * m.cycles;
  })) missing.push("Brak pomiaru obu drążków i spustów ze świeżym obrazem");
  if (!Array.isArray(report.faults) || report.faults.length !== 4 ||
      !Object.entries(reasons).every(([key, reason]) => report.faults.some((f) =>
        f?.key === key && f.reason === "STOP · " + reason &&
        ["STOP · puść spusty i wycentruj drążki",
          "STOP · puść gaz i wycentruj drążki"].includes(f.recovery))))
    missing.push("Brak czterech blokad po zakłóceniach");
  const stable = m.stableStream === true && m.stalls300 === 0 && m.freezes === 0;
  if (!stable) missing.push("Brak potwierdzenia ciągłego strumienia bez zaników");
  return {
    durationMs: m.durationMs,
    cycles: m.cycles,
    movingCycles: m.movingCycles,
    brakedCycles: m.brakedCycles,
    lockedCycles: m.lockedCycles,
    quality: { stableStream: m.stableStream, stalls300: m.stalls300, freezes: m.freezes, stable },
    missing,
  };
}

export function assess(gate, pc, since) {
  const missing = [...pc.missing];
  const latest = gate.automatic.at(-1);
  const completed = gate.automatic.filter((a) => !a.missing.length);
  if (!latest) missing.push("Brak automatycznej próby 5G");
  else if (latest.missing.length)
    missing.push("Ostatnia próba automatyczna nie spełnia 5G", ...latest.missing);
  if (gate.invalid) missing.push("Nieprawidłowe wpisy telemetrii");
  if (!gate.physical || !(Date.parse(gate.physical.at) >= Date.parse(since)))
    missing.push("Brak nowej próby fizycznych Touch w oknie 5Q");
  else missing.push(...gate.physical.missing);
  if (!gate.paired) missing.push("Brak potwierdzonej pary sesji 5G");
  missing.push(...gate.issues);
  return {
    since, pc, completed, latest, physical: gate.physical, paired: gate.paired,
    incomplete: gate.automatic.filter((a) => a.missing.length).map((a) => a.at),
    missing, evidenceComplete: !missing.length,
    note: "Ocena zapisów. Sprzęt wymaga osobnego potwierdzenia przez USB. Wynik nie upoważnia do jazdy.",
  };
}

async function latestReport(dir, since) {
  const folder = join(dir, "tests");
  const names = await readdir(folder).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  for (const name of names.sort().reverse()) {
    if (!name.startsWith(since.slice(0, 10)) || !name.endsWith(".json")) continue;
    const r = JSON.parse(await readFile(join(folder, name), "utf8"));
    if (r?.phase !== "5P") continue;
    if (name !== r.started.replaceAll(":", "-") + ".json") throw new Error();
    if (Date.parse(r.started) >= Date.parse(since)) return r;
  }
}

async function run([from, since, dir = join(homedir(), ".local/state/venom-xr")]) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(since) ||
      new Date(since).toISOString() !== since.replace("Z", ".000Z") ||
      since.slice(0, 10) !== from.slice(0, 10) || Date.parse(since) < Date.parse(from))
    throw new Error();
  const gate = spawnSync(process.execPath, [
    fileURLToPath(new URL("./readiness.mjs", import.meta.url)), from, dir,
  ], { encoding: "utf8" });
  if (![0, 1].includes(gate.status)) throw new Error();
  const report = await latestReport(dir, since);
  const rows = [];
  if (report?.session) {
    const file = join(dir, since.slice(0, 10) + ".jsonl");
    for (const line of (await readFile(file, "utf8")).split("\n")) {
      if (!line.includes(report.session)) continue;
      const row = JSON.parse(line);
      if (row.id === report.session) rows.push(row);
    }
    rows.sort((a, b) => a.seq - b.seq);
  }
  const result = assess(JSON.parse(gate.stdout), assessPC(report, rows), since);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.evidenceComplete ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run(process.argv.slice(2)).catch(() => {
    console.error("Sprawdź dane i argumenty. readiness-5r.mjs początek-5G-UTC początek-5P-5Q-UTC [katalog]");
    process.exitCode = 2;
  });
