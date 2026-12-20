import { appendRecord } from "./records.mjs";

import { readXR, response } from "./read-xr.mjs";

export async function POST(request) {
  const result = await readXR(request, 4096);
  if (result instanceof Response) return result;
  const { item } = result;
  const h = request.headers;
  const quest = /OculusBrowser|QuestBrowser|Meta Quest/i.test(
    h.get("user-agent") ?? "",
  );
  return response((await appendRecord(item, undefined, quest)) ? 204 : 400);
}
