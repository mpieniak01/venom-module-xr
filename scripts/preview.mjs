import { createServer, request } from "node:http";
import { build } from "esbuild";
import { collect } from "./telemetry.mjs";
import { allowed } from "./policy.mjs";

const bundle = await build({
  stdin: {
    contents:
      'import {createRoot} from "react-dom/client"; import App from "./web-next/page"; createRoot(document.querySelector("main")).render(<App/>);',
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  jsx: "automatic",
  bundle: true,
  write: false,
  minify: true,
  platform: "browser",
});
const html =
  '<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="venom-xr-telemetry" content="1"><title>Venom XR · Loona</title><body style="margin:0;background:#040b14"><main></main><script src="/xr.js"></script></body></html>';
const host = "localhost:3318";
const upstream = "http://127.0.0.1:3300";
createServer((req, res) => {
  const { headers, method, url } = req;
  const reject = (code = 403) => res.writeHead(code).end();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; media-src 'self' blob:",
  );
  res.setHeader("Permissions-Policy", "microphone=(), camera=()");
  if (
    headers.host !== host ||
    (headers.origin && headers.origin !== "http://" + host)
  )
    return reject();
  if (url === "/xr/telemetry" || url === "/xr/entry")
    return void collect(req, res);
  if (method === "GET" && url === "/xr")
    return res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(html);
  if (method === "GET" && url === "/xr.js")
    return res
      .writeHead(200, { "Content-Type": "text/javascript" })
      .end(bundle.outputFiles[0].contents);
  if (method === "GET" && url === "/favicon.ico")
    return res.writeHead(204).end();
  if (
    !allowed(method, url) ||
    headers["sec-fetch-site"] !== "same-origin" ||
    (method !== "GET" && !headers.origin)
  )
    return reject();
  const proxy = request(
    upstream + url,
    {
      method,
      headers: {
        Origin: upstream,
        "Sec-Fetch-Site": "same-origin",
        ...(headers["content-type"]
          ? { "Content-Type": headers["content-type"] }
          : {}),
        ...(headers["content-length"]
          ? { "Content-Length": headers["content-length"] }
          : {}),
      },
      timeout: 10000,
    },
    (reply) => {
      res.writeHead(reply.statusCode, { "Content-Type": "application/json" });
      reply.pipe(res);
    },
  );
  proxy.on("timeout", () => proxy.destroy());
  proxy.on("error", () => {
    if (!res.headersSent) reject(502);
    else res.destroy();
  });
  res.on("close", () => proxy.destroy());
  req.pipe(proxy);
}).listen(3318, "127.0.0.1", () =>
  console.log("Venom XR: http://" + host + "/xr"),
);
