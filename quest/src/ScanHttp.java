package pl.venom.xr;

import java.io.*;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class ScanHttp implements ScanTransfer.Transport {
    static final class Denied extends IOException {}

    private final String base, token;

    ScanHttp(String sessionId, String token) {
        if (!ScanTransfer.sessionId(sessionId) || !ScanTransfer.token(token))
            throw new IllegalArgumentException("Invalid scanner pairing");
        base = "/api/vision/v1/scans/" + sessionId + "/";
        this.token = token;
    }

    @Override public ScanTransfer.View read() throws IOException {
        return call("GET", "transfer?source=quest", null, null);
    }

    @Override public ScanTransfer.View chunk(int seq, byte[] bytes, String hash) throws IOException {
        return call("POST", "chunks?source=quest&seq=" + seq, bytes, hash);
    }

    @Override public ScanTransfer.View commit(int count, String hash) throws IOException {
        try {
            JSONObject body = new JSONObject().put("chunk_count", count).put("sha256", hash).put("format", "map");
            return call("POST", "commit?source=quest", body.toString().getBytes(StandardCharsets.UTF_8), null);
        } catch (JSONException invalid) { throw new IOException("Invalid commit"); }
    }

    private ScanTransfer.View call(String method, String route, byte[] bytes, String hash) throws IOException {
        HttpsURLConnection conn = Relay.scan(method, base + route);
        try {
            conn.setRequestProperty("Authorization", "Bearer " + token);
            if (bytes != null) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(bytes.length);
                conn.setRequestProperty("Content-Type", hash == null ? "application/json" : "application/octet-stream");
                if (hash != null) conn.setRequestProperty("X-Chunk-SHA256", hash);
                try (OutputStream out = conn.getOutputStream()) { out.write(bytes); }
            }
            int status = conn.getResponseCode();
            if (status == 403) throw new Denied();
            if (status == 409) {
                // A concurrent session cancellation may reject a chunk before returning its receipt.
                try (InputStream input = conn.getErrorStream()) {
                    if (input != null && "scan_not_open".equals(new JSONObject(
                            new String(readBounded(input, 4096), StandardCharsets.UTF_8)).optString("detail")))
                        throw new ScanTransfer.Closed();
                } catch (JSONException invalid) { /* Generic HTTP error below. */ }
            }
            if (status != 200) throw new IOException("Vision HTTP " + status);
            try (InputStream input = conn.getInputStream()) {
                return parse(new JSONObject(new String(readBounded(input, 256 * 1024), StandardCharsets.UTF_8)));
            } catch (JSONException invalid) { throw new IOException("Invalid Vision receipt"); }
        } finally { conn.disconnect(); }
    }

    static byte[] readBounded(InputStream input, int limit) throws IOException {
        if (input == null) throw new IOException("Map unavailable");
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int n;
        while ((n = input.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new IOException("Transfer interrupted");
            if (n > limit - data.size()) throw new IOException("Payload too large");
            data.write(buffer, 0, n);
        }
        return data.toByteArray();
    }

    private static String nullable(JSONObject object, String name) throws JSONException {
        return object.isNull(name) ? null : object.getString(name);
    }

    private static ScanTransfer.View parse(JSONObject view) throws JSONException {
        JSONObject transfer = view.getJSONObject("transfer");
        JSONObject map = view.optJSONObject("map");
        return new ScanTransfer.View(view.getString("session_id"), view.getString("source"),
            view.getString("session_status"), view.getString("status"),
            transfer.getInt("next_seq"), transfer.getInt("received_bytes"),
            nullable(transfer, "committed_sha256"), transfer.isNull("chunk_count") ? -1 : transfer.getInt("chunk_count"),
            nullable(transfer, "format"), map == null ? null : map.getString("map_id"),
            map == null ? null : map.getString("revision"));
    }
}
