import { appendRecord } from "./records.mjs";

import { isQuestBrowser } from "./quest-browser.mjs";
import { readXR, response } from "./read-xr.mjs";

export async function POST(request) {
  const result = await readXR(request, 4096);
  if (result instanceof Response) return result;
  const { item } = result;
  const h = request.headers;
  const quest = isQuestBrowser(h.get("user-agent") ?? "");
  return response((await appendRecord(item, undefined, quest)) ? 204 : 400);
}
