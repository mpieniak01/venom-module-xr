export const response = (status) => new Response(null, { status });

export async function readXR(request, limit) {
  const h = request.headers;
  const origin = h.get("origin");
  if (
    process.env.NEXT_PUBLIC_FEATURE_XR !== "true" ||
    h.get("sec-fetch-site") !== "same-origin" ||
    !origin ||
    !["http:", "https:"].some(
      (scheme) => origin === scheme + "//" + h.get("host"),
    )
  )
    return response(403);
  if (h.get("content-type")?.split(";")[0].trim() !== "application/json")
    return response(415);
  if (!request.body) return response(400);
  const bytes = new Uint8Array(limit);
  let length = 0;
  let item;
  try {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return response(413);
      }
      bytes.set(value, length);
      length += value.length;
    }
    item = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, length),
      ),
    );
  } catch {
    return response(400);
  }
  return { item };
}
