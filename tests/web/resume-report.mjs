// From the XR module: node tests/web/resume-report.mjs 2026-12-20T13:38:50Z < day.jsonl
// Only session aggregates go to stdout. Never echo input, identifiers or error text.
import { createInterface } from "node:readline";

const fields = ["renderMax", "videoMax", "replyMax", "gapMax"];
const counters = [
  "frames",
  "joint",
  "dual",
  "hidden",
  "resumed",
  "afterJoint",
  "afterDual",
];
const count = (n) => Number.isSafeInteger(n) && n >= 0;

function utc(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)
  )
    return NaN;
  const time = Date.parse(value);
  // Date.parse may normalize an impossible calendar day.
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 19) === value.slice(0, 19)
    ? time
    : NaN;
}

function source(row) {
  if (!row?.training) return;
  if (row.emulated === true && row.trial?.auto === true) return "emulatedAuto";
  if (row.quest === true && !row.emulated && !row.trial?.auto)
    return "nativeQuestTraining";
}

function distribution(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return {
    n,
    median: n
      ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2
      : null,
    max: values.at(-1) ?? null,
  };
}

function summarize(sessions) {
  const stats = {
    sessions: sessions.size,
    ended: 0,
    incomplete: 0,
    missingStart: 0,
    missingEnd: 0,
    missingSeq: 0,
    duplicates: 0,
    trials: 0,
    passed8: 0,
    retries7to6: 0,
    sessionsWithRetry: 0,
    ...Object.fromEntries(counters.map((k) => [k, 0])),
    sessionsWithDualAfterResume: 0,
    resumedWithoutReport: 0,
    replies: 0,
    expired: 0,
    sessionsWithExpiry: 0,
  };
  const reports = [];
  for (const session of sessions.values()) {
    const rows = [...session.rows.values()].sort((a, b) => a.seq - b.seq);
    const first = rows[0],
      last = rows.at(-1);
    const started = first.event === "start" && first.seq === 1,
      ended = last.event === "end";
    const missing = last.seq - rows.length;
    const trial = last.passed !== undefined;
    const passed = ended && last.passed === 8;
    stats.duplicates += session.duplicates;
    stats.missingStart += Number(!started);
    stats.missingEnd += Number(!ended);
    stats.missingSeq += missing;
    stats.ended += Number(ended);
    stats.trials += Number(trial);
    stats.passed8 += Number(passed);
    if (!started || !ended || missing || (trial && !passed)) stats.incomplete++;

    // A transition is not evidence of an expiry. A hidden event can also reset step 7.
    let retries = 0;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i - 1].passed === 7 && rows[i].passed === 6) retries++;
    }
    stats.retries7to6 += retries;
    if (retries) stats.sessionsWithRetry++;

    // The snapshots are cumulative. Use the last one once even for interrupted sessions.
    const { training, resume } = last;
    for (const key of counters) {
      stats[key] += training[key];
    }
    if (training.resumed && training.afterDual)
      stats.sessionsWithDualAfterResume++;
    if (
      ended &&
      training.resumed &&
      resume &&
      [...fields, "replies", "expired"].every((k) => count(resume[k]))
    ) {
      reports.push(resume);
      stats.replies += resume.replies;
      stats.expired += resume.expired;
      if (resume.expired) stats.sessionsWithExpiry++;
    } else if (training.resumed) stats.resumedWithoutReport++;
  }
  stats.reports = reports.length;
  // Each number is the maximum over the last resume in one session, not a raw frame time.
  stats.sessionMaximaMs = Object.fromEntries(
    fields.map((key) => [
      key,
      distribution(
        reports
          .filter((r) => key !== "replyMax" || r.replies > 0)
          .map((r) => r[key]),
      ),
    ]),
  );
  return stats;
}

async function analyze(since) {
  const groups = { emulatedAuto: new Map(), nativeQuestTraining: new Map() };
  let invalidLines = 0;
  for await (const line of createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  })) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      invalidLines++;
      continue;
    }
    const kind = source(row);
    if (!kind) continue;
    const { id, seq, event, trial, training, resume } = row;
    const received = utc(row.received);
    if (
      !Number.isFinite(received) ||
      typeof id !== "string" ||
      !id ||
      !count(seq) ||
      seq < 1 ||
      !["start", "sample", "hidden", "visible", "pagehide", "end"].includes(
        event,
      ) ||
      (trial && (!count(trial.passed) || trial.passed > 8)) ||
      !counters.every((key) => count(training[key]))
    ) {
      invalidLines++;
      continue;
    }
    const group = groups[kind];
    // Include whole sessions only, by earliest observed receipt. A late save can follow end.
    if (received < since) {
      group.set(id, null);
      continue;
    }
    if (!group.has(id)) group.set(id, { rows: new Map(), duplicates: 0 });
    const session = group.get(id);
    if (!session) continue;
    if (session.rows.has(seq)) session.duplicates++;
    else
      session.rows.set(seq, {
        seq,
        event,
        passed: trial?.passed,
        training,
        resume,
      });
  }
  const result = { sinceUtc: new Date(since).toISOString(), invalidLines };
  for (const [name, group] of Object.entries(groups)) {
    for (const [id, value] of group) if (!value) group.delete(id);
    result[name] = summarize(group);
  }
  return result;
}

const args = process.argv.slice(2);
if (args[0] === "--since") args.shift();
const since = utc(args[0]);
if (args.length !== 1 || !Number.isFinite(since)) {
  console.error(
    "Usage: node tests/web/resume-report.mjs [--since] YYYY-MM-DDTHH:mm:ss[.sss]Z < sessions.jsonl",
  );
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await analyze(since), null, 2));
  } catch {
    console.error("Could not analyze session stream.");
    process.exitCode = 1;
  }
}
