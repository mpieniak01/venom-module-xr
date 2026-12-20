// Deliberately narrower than the Loona API. Match raw paths, never forwarded URLs.
export function allowed(method, url) {
  const prefix = "/api/loona/v1/";
  if (!url.startsWith(prefix)) return false;
  const path = url.slice(prefix.length);
  switch (method) {
    case "GET":
      return /^(status|operations\/[\w-]+|media\/[\w-]+\/events)$/.test(path);
    case "POST":
      return /^(media|media\/[\w-]+\/(signal|frame))$/.test(path);
    case "DELETE":
      return /^media\/[\w-]+$/.test(path);
    default:
      return false;
  }
}
