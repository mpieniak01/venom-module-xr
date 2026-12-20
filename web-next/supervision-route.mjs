import { createReceiver } from "./watchdog.ts";
import { readXR, response } from "./read-xr.mjs";

// One simulated receiver per process. No device adapters, disk or React rendering.
const receiver = createReceiver();
export async function POST(request) {
  const start = performance.now();
  const result = await readXR(request, 256);
  if (result instanceof Response) return result;
  const pulse = result.item;
  if (!pulse || typeof pulse !== "object" || Array.isArray(pulse))
    return response(400);
  const { token, intent, probe } = pulse;
  if (
    typeof token !== "string" ||
    (token !== "" && !/^[0-9a-f-]{36}$/.test(token)) ||
    !["neutral", "stop", "hold", "move"].includes(intent) ||
    Object.keys(pulse).length !== (probe === undefined ? 2 : 3) ||
    (probe !== undefined &&
      (intent !== "move" || !Number.isSafeInteger(probe) || probe <= 0))
  )
    return response(400);
  try {
    const headers = { "Cache-Control": "no-store" };
    const grant = receiver.accept({ intent, token });
    if (probe)
      headers["Server-Timing"] =
        'xr;desc="' + probe + '";dur=' + (performance.now() - start).toFixed(2);
    return Response.json(grant, { headers });
  } catch {
    return response(503);
  }
}
