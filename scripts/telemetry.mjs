import { appendFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const flags = [
  "left",
  "right",
  "both",
  "video",
  "combined",
  "movement",
  "stop",
  "movingWithVideo",
];
const counters = [
  "seq",
  "elapsedMs",
  "frames",
  "jointSamples",
  "width",
  "height",
];
export function valid(v) {
  return (
    v &&
    typeof v === "object" &&
    Object.keys(v).length === flags.length + counters.length + 2 &&
    typeof v.id === "string" &&
    /^[a-f0-9-]{36}$/.test(v.id) &&
    ["start", "sample", "hidden", "visible", "pagehide", "end"].includes(
      v.event,
    ) &&
    flags.every((k) => typeof v[k] === "boolean") &&
    counters.every((k) => Number.isSafeInteger(v[k]) && v[k] >= 0)
  );
}

export function validEntry(v) {
  return (
    !!v &&
    typeof v === "object" &&
    Object.keys(v).length === 12 &&
    typeof v.id === "string" &&
    /^[a-f0-9-]{36}$/.test(v.id) &&
    [
      "outside",
      "camera",
      "ready",
      "unsupported",
      "pointer",
      "cancel",
      "click",
      "request",
      "waiting",
      "granted",
      "import",
      "renderer",
      "binding",
      "bound",
      "frame",
      "ended",
      "rejected",
      "failed",
    ].includes(v.stage) &&
    ["seq", "elapsedMs"].every(
      (k) => Number.isSafeInteger(v[k]) && v[k] >= 0,
    ) &&
    ["trusted", "activation", "secure", "focus", "visible", "xr"].every(
      (k) => typeof v[k] === "boolean",
    ) &&
    [true, false, null].includes(v.policy) &&
    typeof v.error === "string" &&
    /^[A-Za-z]{0,48}$/.test(v.error)
  );
}

export async function collect(
  req,
  res,
  dir = join(homedir(), ".local/state/venom-xr"),
) {
  const reply = (code) => res.writeHead(code).end();
  if (
    req.method !== "POST" ||
    req.headers.origin !== "http://localhost:3318" ||
    req.headers["sec-fetch-site"] !== "same-origin" ||
    req.headers["content-type"] !== "application/json"
  )
    return reply(403);
  let body = "";
  try {
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return reply(413);
    }
    const data = JSON.parse(body);
    const entry = req.url === "/xr/entry";
    if (!(entry ? validEntry(data) : valid(data))) return reply(400);
    const received = new Date().toISOString();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await appendFile(
      join(dir, received.slice(0, 10) + (entry ? ".entry.jsonl" : ".jsonl")),
      JSON.stringify({ received, ...data }) + "\n",
      { mode: 0o600, flush: true },
    );
    reply(204);
  } catch (error) {
    reply(error instanceof SyntaxError ? 400 : 500);
  }
}
