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

// Only for the opt-in Playwright test. The browser context checks origin first.
export function liveRequestAllowed(method, path, search, serverAction) {
  if (path === "/api/loona/v1/reservation") return method === "GET" && !search;
  if (path === "/xr/telemetry" || path === "/xr/supervision")
    return method === "POST" && !search;
  if (path === "/xr")
    return method === "GET" || (method === "POST" && serverAction);
  if (path.startsWith("/_next/")) return method === "GET";
  return allowed(method, path + search);
}

// These dashboard polls stay blocked. Classify them only for the test report.
const dashboardReads = new Set([
  "/api/v1/queue/status",
  "/api/v1/system/llm-servers/active",
  "/api/v1/system/cost-mode",
  "/api/v1/system/autonomy",
  "/api/v1/system/status",
  "/api/v1/config/runtime",
  "/api/v1/metrics",
  "/api/v1/tasks",
  "/api/v1/models/usage",
  "/api/v1/metrics/tokens",
  "/api/v1/git/status",
]);

export function isDashboardRead(method, path) {
  return method === "GET" && dashboardReads.has(path);
}
