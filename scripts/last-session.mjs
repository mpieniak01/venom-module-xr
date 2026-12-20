import { homedir } from "node:os";
import { join } from "node:path";
import { readdir, readFile } from "node:fs/promises";

const dir = join(homedir(), ".local/state/venom-xr");
const files = await readdir(dir).catch((error) => {
  if (error.code === "ENOENT") return [];
  throw error;
});
let latest;
for (const name of files
  .filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n))
  .sort()
  .reverse()) {
  const lines = (await readFile(join(dir, name), "utf8")).trim().split("\n");
  for (const line of lines.reverse()) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!latest || (record.id === latest.id && record.seq > latest.seq))
      latest = record;
  }
  if (latest) break;
}
if (!latest) console.log("Brak zapisanej sesji VR.");
else console.log(JSON.stringify(latest, null, 2));
