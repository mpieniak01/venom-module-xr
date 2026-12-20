import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { valid, validEntry } from "./records.mjs";

async function tail(path) {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, 262144);
    const { buffer, bytesRead } = await handle.read(
      Buffer.alloc(length),
      0,
      length,
      size - length,
    );
    return buffer
      .toString("utf8", 0, bytesRead)
      .split("\n")
      .slice(size > length ? 1 : 0);
  } finally {
    await handle.close();
  }
}

export async function readDashboard(
  dir = join(homedir(), ".local/state/venom-xr"),
) {
  const files = await readdir(dir).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const result = { emulator: {}, quest: {}, other: {} };
  for (const entry of [false, true]) {
    const pattern = entry
      ? /^\d{4}-\d{2}-\d{2}\.entry\.jsonl$/
      : /^\d{4}-\d{2}-\d{2}\.jsonl$/;
    const latest = new Map();
    for (const file of files
      .filter((n) => pattern.test(n))
      .sort()
      .slice(-7)) {
      for (const line of await tail(join(dir, file))) {
        let row;
        try {
          row = JSON.parse(line);
        } catch {
          continue;
        }
        if (
          !row ||
          typeof row.received !== "string" ||
          !Number.isFinite(Date.parse(row.received))
        )
          continue;
        const { received, emulated, quest, ...v } = row;
        if (
          entry
            ? !validEntry(v) ||
              ["camera", "outside", "pointer", "cancel"].includes(v.stage)
            : !valid(v)
        )
          continue;
        const source = emulated ? "emulator" : quest ? "quest" : "other";
        const key = source + v.id;
        if ((latest.get(key)?.seq ?? -1) >= v.seq) continue;
        latest.set(key, { ...v, source, received });
      }
    }
    const field = entry ? "attempt" : "session";
    for (const v of latest.values()) {
      const target = result[v.source];
      if (target[field]?.received >= v.received) continue;
      const {
        received,
        stage,
        error,
        event,
        signal,
        frames,
        jointSamples,
        dualStickSamples,
        width,
        height,
        left,
        right,
        video,
        stop,
      } = v;
      target[field] = entry
        ? { received, stage, error }
        : {
            received,
            ...(v.trial ? { trial: v.trial } : {}),
            ...(v.touch ? { touch: v.touch } : {}),
            ...(v.training ? { training: v.training } : {}),
            event,
            signal,
            frames,
            jointSamples,
            dualStickSamples,
            width,
            height,
            left,
            right,
            video,
            stop,
          };
    }
  }
  return result;
}
