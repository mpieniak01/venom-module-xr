// Opt-in local USB relay for a single training page. No tokens or bodies in logs.
import http from "node:http";
import net from "node:net";

const host = "127.0.0.1";
const upstream = { hostname: host, port: 3300 };
let assets = 0;
const server = http.createServer((req, res) => {
  const started = performance.now();
  if (req.url.startsWith("/_next/static/")) {
    if (++assets % 30 === 1) console.log("assets", assets);
  } else if (req.method === "GET" && req.url.startsWith("/xr")) {
    console.log("page", new Date().toISOString(), req.url === "/xr?training=1");
  }
  const post = req.method === "POST";
  const get = req.method === "GET";
  if (
    !(
      (/^\/xr\?training=1(?:&run=\d{13})?$/.test(req.url) && get) ||
      ((req.url === "/xr/telemetry" || req.url === "/xr/supervision") &&
        post) ||
      (get && req.url.startsWith("/_next/static/"))
    )
  ) {
    if (req.url.startsWith("/xr") || req.url.startsWith("/_next/"))
      console.log("rejected", req.url.split("?")[0].slice(0, 40));
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 8192) req.destroy();
  });
  req.on("end", () => {
    let item;
    if (post && body) {
      try {
        const payload = JSON.parse(body);
        item = payload;
      } catch {
        res.writeHead(400).end();
        return;
      }
    }
    const kind = item?.intent ?? item?.event ?? item?.stage;
    const seq = item?.probe;
    const measured = kind === "move" && Number.isSafeInteger(seq) && seq > 0;
    const sent = performance.now();
    const out = http.request(
      { ...upstream, path: req.url, method: req.method, headers: req.headers },
      (r) => {
        const ms = Math.round(performance.now() - sent);
        if (measured) {
          r.headers["server-timing"] = 'xr;desc="' + seq + '";dur=' + ms;
          res.on("finish", () => {
            const total = Math.round(performance.now() - started);
            if (seq % 200 === 0 || total >= 80)
              console.log("move", new Date().toISOString(), seq, ms, total);
          });
        }
        if (
          [
            "start",
            "visible",
            "hidden",
            "end",
            "ready",
            "click",
            "granted",
            "frame",
            "rejected",
          ].includes(kind)
        )
          console.log(new Date().toISOString(), kind, r.statusCode);
        if (r.statusCode >= 400) console.log("upstream", r.statusCode);
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    out.on("error", () => res.writeHead(502).end());
    out.end(body);
  });
});
server.on("upgrade", (req, s, head) => {
  if (!req.url.startsWith("/_next/")) return s.destroy();
  const link = net.connect(upstream.port, host, () => {
    link.write(
      "GET " +
        req.url +
        " HTTP/1.1\r\n" +
        Object.entries(req.headers)
          .map(([k, v]) => k + ": " + v)
          .join("\r\n") +
        "\r\n\r\n",
    );
    link.write(head);
    s.pipe(link).pipe(s);
  });
  link.on("error", () => s.destroy());
  s.on("error", () => link.destroy());
  s.on("close", () => link.destroy());
});
server.listen(0, host, () => {
  const port = server.address().port;
  if (process.send) process.send(port);
  else console.log(process.pid, port);
});
if (process.send) process.once("disconnect", () => process.exit(0));
setTimeout(() => process.exit(0), 20 * 60 * 1000);
