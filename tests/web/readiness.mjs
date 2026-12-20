// Offline assessment only. Read one UTC day and never output session IDs.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { valid } from "../../web-next/records.mjs";

const [, , since, dir = join(homedir(), ".local/state/venom-xr")] =
  process.argv;
const from = Date.parse(since);
if (
  !Number.isFinite(from) ||
  !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(since) ||
  new Date(from).toISOString() !== since.replace("Z", ".000Z")
) {
  console.error("node tests/web/readiness.mjs YYYY-MM-DDTHH:mm:ssZ [katalog]");
  process.exit(2);
}
const data = await readFile(
  join(dir, since.slice(0, 10) + ".jsonl"),
  "utf8",
).catch(() => {
  console.error("Brak odczytu telemetrii z podanego dnia UTC");
  process.exit(2);
});
const runs = new Map();
for (const line of data.split("\n")) {
  if (!line.trim()) continue;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    // The native report already counts malformed lines across both logs.
    continue;
  }
  if (!row || typeof row !== "object") continue;
  const { received, emulated, quest, ...r } = row;
  if (emulated !== true || !(Date.parse(received) >= from)) continue;
  if (!runs.has(r.id)) runs.set(r.id, []);
  runs.get(r.id).push({ r, received, quest });
}
function analyze(run) {
  const rows = run.sort((a, b) => a.r.seq - b.r.seq).map((x) => x.r);
  const last = rows.at(-1),
    stats = last.resume;
  const missing = [];
  if (!run.every((x) => x.quest === true))
    missing.push("Brak oznaczenia przeglądarki Quest w całym autoteście");
  if (
    !rows.every(
      (r, i) =>
        valid(r) &&
        r.seq === i + 1 &&
        r.trial?.auto === true &&
        r.training?.robot === "sim" &&
        !r.video &&
        (!i || r.elapsedMs >= rows[i - 1].elapsedMs),
    )
  )
    missing.push("Niespójna telemetria symulatora");
  if (rows[0].event !== "start" || last.event !== "end")
    missing.push("Niepełna sesja");
  const seventh = rows.findLast((r) => r.trial?.passed === 6);
  const start = rows.find((r) => r.seq > seventh?.seq && r.trial?.passed === 7);
  const stop = rows.find((r) => r.seq > start?.seq && r.trial?.passed === 8);
  const windowMs = stop && start ? stop.elapsedMs - start.elapsedMs : 0;
  if (windowMs < 120000 || last.trial?.passed !== 8 || !stats?.moves?.length)
    missing.push("Brak 120 s z pomiarem MOVE i wynikiem 8/8");
  const hidden = rows.find((r) => r.event === "hidden");
  if (
    !last.training?.afterDual ||
    !last.movement ||
    !rows.some(
      (r) =>
        r.event === "visible" &&
        r.seq > hidden?.seq &&
        r.seq < (start?.seq ?? last.seq),
    ) ||
    rows.some(
      (r) =>
        r.seq >= start?.seq &&
        r.seq < stop?.seq &&
        (r.trial?.passed !== 7 || r.event === "hidden"),
    )
  )
    missing.push("Brak ruchu po wznowieniu z oboma drążkami");
  if (!stats?.replies || stats.expired !== 0)
    missing.push("Brak ciągłej zgody po wznowieniu");
  return {
    at: run[0].received,
    end: run.at(-1).received,
    rows: rows.length,
    windowMs,
    replies: stats?.replies,
    replyMax: stats?.replyMax,
    expired: stats?.expired,
    missing,
  };
}
const automatic = [...runs.values()]
  .filter((run) => run.some(({ r }) => r.trial?.auto))
  .map(analyze)
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
const report = spawnSync(
  process.execPath,
  [fileURLToPath(new URL("./native-report.mjs", import.meta.url)), since, dir],
  { encoding: "utf8" },
);
if ((report.status !== 0 && report.status !== 1) || !report.stdout) {
  console.error("Nie udało się odczytać raportu Touch");
  process.exit(2);
}
const native = JSON.parse(report.stdout);
const endurance = automatic.at(-1);
const physical = native.training
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  .at(-1);
const paired =
  !!endurance &&
  !endurance.missing.length &&
  report.status === 0 &&
  !native.skipped.invalid &&
  !!physical &&
  !physical.missing.length &&
  (Date.parse(physical.at) > Date.parse(endurance.end) ||
    Date.parse(physical.end) < Date.parse(endurance.at));
console.log(
  JSON.stringify(
    {
      since,
      automatic,
      physical: physical ?? null,
      issues: native.issues,
      invalid: native.skipped.invalid,
      paired,
      note: "Oznaczenie przeglądarki nie uwierzytelnia sprzętu. Sprawdź USB i testy awarii osobno. Raport nie uruchamia sprzętu.",
    },
    null,
    2,
  ),
);
process.exitCode = paired ? 0 : 1;
