package pl.venom.xr;

import java.io.*;
import java.net.*;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import static java.nio.charset.StandardCharsets.ISO_8859_1;

/** Single Venom origin. Android validates its IP and the app-private CA. */
final class Relay {
    private static final String HOME = "/xr?quest=1";
    private final String host;
    private final String cookie;
    private String pending;
    private long issued;

    interface Assets { InputStream open(String name) throws IOException; }
    private final Assets assets;

    Relay(int port, Assets assets) {
        this.assets = assets;
        host = "127.0.0.1:" + port;
        cookie = "vxr" + port + "=" + UUID.randomUUID();
    }

    synchronized String ticket() {
        pending = "/open/" + UUID.randomUUID();
        issued = System.nanoTime();
        return "http://" + host + pending;
    }

    private synchronized boolean consume(String path) {
        if (!path.equals(pending) || System.nanoTime() - issued > 60000000000L) return false;
        pending = null;
        return true;
    }

    private static HttpsURLConnection connect(String path) throws IOException {
        HttpsURLConnection conn = (HttpsURLConnection) URI.create(Site.ORIGIN + path).toURL().openConnection();
        conn.setConnectTimeout(3500);
        conn.setReadTimeout(scanTransfer("POST", path) ? 15000 : path.startsWith("/api/") ? 5000 : 15000);
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        return conn;
    }

    static HttpsURLConnection questCapabilities() throws IOException {
        HttpsURLConnection conn = connect("/api/vision/v1/quest/capabilities");
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Accept", "application/json");
        return conn;
    }

    private static HttpsURLConnection questPost(String path, QuestSession session) throws IOException {
        HttpsURLConnection conn = connect(path);
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Origin", Site.ORIGIN);
        conn.setRequestProperty("Sec-Fetch-Site", "same-origin");
        if (session.viewKey != null) conn.setRequestProperty("X-Vision-View", session.viewKey);
        return conn;
    }

    static HttpsURLConnection questVision(QuestSession session) throws IOException {
        if (!session.ready()) throw new IOException("Quest capability required");
        // Never send scoped packets to the legacy route, even after a server rollback.
        HttpsURLConnection conn = questPost("/api/vision/v1/quest/live", session);
        conn.setRequestProperty("X-Vision-Quest-Scope", session.scope.wire);
        conn.setRequestProperty("X-Vision-Quest-Profile", session.profile.wire);
        if (session.allowsOperatorProfileControl())
            conn.setRequestProperty("X-Vision-Quest-Profile-Control", "1");
        return conn;
    }

    static HttpsURLConnection questStop(QuestSession session) throws IOException {
        return questPost("/api/vision/v1/quest/stop", session);
    }

    static HttpsURLConnection scan(String method, String path) throws IOException {
        if (!scanTransfer(method, path) && !scanPairing(method, path)) throw new IOException("Scanner route denied");
        HttpsURLConnection conn = connect(path);
        conn.setRequestMethod(method);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("Origin", Site.ORIGIN);
        conn.setRequestProperty("Sec-Fetch-Site", "same-origin");
        return conn;
    }

    static void probe() throws IOException {
        HttpsURLConnection conn = connect("/api/xr/v1/status");
        try {
            int code = conn.getResponseCode();
            if (code != 200) throw new IOException("XR HTTP " + code);
        } finally { conn.disconnect(); }
    }

    private static boolean scanTransfer(String method, String path) {
        String base = "/api/vision/v1/scans/[A-Za-z0-9][A-Za-z0-9_-]{0,63}/";
        if ("GET".equals(method)) return path.matches(base + "transfer\\?source=quest");
        if (!"POST".equals(method)) return false;
        return path.matches(base + "(progress|commit)\\?source=quest")
            || path.matches(base + "chunks\\?source=quest&seq=(0|[1-9][0-9]?|1[01][0-9]|12[0-7])");
    }

    private static boolean scanPairing(String method, String path) {
        return "POST".equals(method) && path.matches("/api/vision/v1/scans/quest-pairing/(request|poll)");
    }

    private static boolean scanHome(String path) {
        return path.matches("/xr\\?quest=1&session=[A-Za-z0-9][A-Za-z0-9_-]{0,63}");
    }

    static boolean allowed(String method, String path) {
        String route = path.split("\\?", 2)[0];
        if (route.contains("..") || route.contains("\\") || path.contains("#")) return false;
        if (scanTransfer(method, path) || scanPairing(method, path)) return true;
        switch (method) {
            case "GET":
                return route.matches("/api/v1/rider/(status|config|camera/raw|camera/pipeline)")
                    || route.equals("/api/vision/v1/status")
                    || route.matches("/api/loona/v1/(reservation|status|operations/[\\w-]+|media/[\\w-]+/(events|frame))");
            case "POST":
                return route.matches("/xr/(supervision|telemetry)")
                    || route.equals("/api/vision/v1/live")
                    || route.matches("/api/v1/rider/(control|goal/s2_camera_preview|camera/pipeline)")
                    || route.matches("/api/loona/v1/(reservation|stop|teleop|media|media/[\\w-]+/(signal|frame))");
            case "PUT": return route.equals("/api/vision/v1/live-profile");
            case "DELETE": return route.matches("/api/loona/v1/media/[\\w-]+");
            default: return false;
        }
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < 16384; i++) {
            int b = in.read();
            if (b == '\r' && in.read() == '\n') return text.toString();
            if (b < 32 || b > 126) throw new IOException("Invalid header");
            text.append((char)b);
        }
        throw new IOException("Header too long");
    }

    private static void reply(OutputStream out, int code, String headers) throws IOException {
        out.write(("HTTP/1.1 " + code + " XR\r\nConnection: close\r\nCache-Control: no-store\r\n"
            + "Referrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\n"
            + headers + "\r\n").getBytes(ISO_8859_1));
    }

    void handle(InputStream stream, OutputStream out, Runnable active) throws IOException {
        DataInputStream in = new DataInputStream(new BufferedInputStream(stream));
        String[] parts = line(in).split(" ");
        if (parts.length != 3 || !parts[2].equals("HTTP/1.1")) return;
        String method = parts[0], path = parts[1];
        Map<String,String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        int size = 0;
        for (String line; !(line = line(in)).isEmpty();) {
            size += line.length();
            int split = line.indexOf(':');
            if (size > 65536 || split <= 0 ||
                headers.put(line.substring(0, split), line.substring(split + 1).trim()) != null) return;
        }
        if (!host.equals(headers.get("Host")) || headers.containsKey("Transfer-Encoding")) {
            reply(out, 400, "");
            return;
        }
        if ("GET".equals(method) && consume(path)) {
            reply(out, 302, "Location: " + HOME + "\r\nSet-Cookie: " + cookie
                + "; Path=/; HttpOnly; SameSite=Strict\r\n");
            return;
        }
        boolean write = !"GET".equals(method);
        boolean same = ("http://" + host).equals(headers.get("Origin"))
            && "same-origin".equals(headers.get("Sec-Fetch-Site"));
        if (!Arrays.asList(headers.getOrDefault("Cookie","").split("; *")).contains(cookie)
                || (write && !same)) {
            reply(out, 403, "");
            return;
        }
        if (!write && (path.equals(HOME) || scanHome(path) || path.equals("/panel.js"))) {
            boolean html = !path.equals("/panel.js");
            try (InputStream asset = assets.open(html ? "index.html" : "panel.js")) {
                reply(out, 200, "Content-Type: " + (html ? "text/html" : "text/javascript")
                    + "; charset=utf-8\r\n");
                copy(asset, out);
            }
            return;
        }
        if (!allowed(method, path)) {
            reply(out, 404, "");
            return;
        }
        boolean scan = scanTransfer(method, path);
        if (scan) {
            String bearer = headers.getOrDefault("Authorization", "");
            boolean chunk = path.contains("/chunks?");
            String type = headers.getOrDefault("Content-Type", "");
            if (!bearer.matches("Bearer smx2_[A-Za-z0-9_-]{43}")
                    || !"same-origin".equals(headers.get("Sec-Fetch-Site"))) {
                reply(out, 403, "");
                return;
            }
            if (write && (chunk ? !"application/octet-stream".equals(type)
                    || !headers.getOrDefault("X-Chunk-SHA256", "").matches("[a-f0-9]{64}")
                    : !"application/json".equals(type))) {
                reply(out, 400, "");
                return;
            }
        }
        int length;
        try { length = Integer.parseInt(headers.getOrDefault("Content-Length","0")); }
        catch (NumberFormatException invalid) { reply(out, 400, ""); return; }
        if (length < 0 || length > 1048576 || (!write && length > 0)) {
            reply(out, 413, "");
            return;
        }
        if (scanPairing(method, path) && (length > 4096 || !"application/json".equals(headers.get("Content-Type")))) {
            reply(out, 400, "");
            return;
        }
        byte[] body = new byte[length];
        in.readFully(body);
        active.run();
        HttpsURLConnection conn = connect(path);
        try {
            conn.setRequestMethod(method);
            // Keep wire lengths meaningful on Android (no transparent gzip).
            conn.setRequestProperty("Accept-Encoding", "identity");
            for (String key : Arrays.asList("Content-Type","Accept","User-Agent","Accept-Language",
                    "X-Rider-Session","X-Rider-Device-Session")) {
                if (headers.containsKey(key)) conn.setRequestProperty(key, headers.get(key));
            }
            if (scan) {
                conn.setRequestProperty("Authorization", headers.get("Authorization"));
                if (path.contains("/chunks?")) conn.setRequestProperty("X-Chunk-SHA256", headers.get("X-Chunk-SHA256"));
            }
            if (write) {
                conn.setRequestProperty("Origin", Site.ORIGIN);
                conn.setRequestProperty("Sec-Fetch-Site","same-origin");
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(length);
                try (OutputStream upstream = conn.getOutputStream()) { upstream.write(body); }
            }
            int code = conn.getResponseCode();
            StringBuilder response = new StringBuilder();
            for (Map.Entry<String,List<String>> h : conn.getHeaderFields().entrySet()) {
                if (h.getKey() == null) continue;
                String name = h.getKey().toLowerCase(Locale.ROOT);
                if (name.equals("content-type") || name.equals("server-timing") || name.startsWith("x-rider-") || name.startsWith("x-loona-"))
                    response.append(name).append(": ").append(h.getValue().get(0)).append("\r\n");
            }
            long responseSize = conn.getHeaderField("Transfer-Encoding") == null ? conn.getContentLengthLong() : -1;
            try (InputStream bytes = code >= 400 ? conn.getErrorStream() : conn.getInputStream()) {
                forward(out, code, response.toString(), responseSize, bytes);
            }
        } finally { conn.disconnect(); }
    }

    static void forward(OutputStream out, int code, String headers, long size, InputStream bytes) throws IOException {
        if (code == 204 || code == 304) {
            reply(out, code, headers);
            return;
        }
        // A truncated fixed-length response must remain short. For unknown
        // lengths send the final chunk only after a successful upstream EOF.
        if (size >= 0) {
            reply(out, code, headers + "Content-Length: " + size + "\r\n");
            if (bytes != null) copy(bytes, out);
            return;
        }
        reply(out, code, headers + "Transfer-Encoding: chunked\r\n");
        if (bytes != null) {
            byte[] buffer = new byte[32768];
            for (int n; (n = bytes.read(buffer)) != -1;) {
                if (n == 0) continue;
                out.write((Integer.toHexString(n) + "\r\n").getBytes(ISO_8859_1));
                out.write(buffer, 0, n);
                out.write('\r');
                out.write('\n');
            }
        }
        out.write("0\r\n\r\n".getBytes(ISO_8859_1));
    }

    private static void copy(InputStream bytes, OutputStream out) throws IOException {
        byte[] buffer = new byte[32768];
        for (int n; (n = bytes.read(buffer)) != -1;) out.write(buffer,0,n);
    }
}
