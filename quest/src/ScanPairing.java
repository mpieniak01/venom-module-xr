package pl.venom.xr;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONException;
import org.json.JSONObject;

/** Requests a scoped transfer; only the Vision operator may approve it. */
final class ScanPairing {
    static final class Expired extends IOException {}

    private final String claim = randomClaim();
    private String requestId;
    private String sessionId;
    private String token;

    private static String randomClaim() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder text = new StringBuilder(64);
        for (byte value : bytes) text.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        return text.toString();
    }

    private JSONObject post(String route, JSONObject body) throws IOException, JSONException {
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection connection = Relay.scan("POST", "/api/vision/v1/scans/quest-pairing/" + route);
        try {
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(bytes.length);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            int status = connection.getResponseCode();
            if (status == 403 && "poll".equals(route)) throw new Expired();
            if (status != 200) throw new IOException("Pairing unavailable");
            try (InputStream input = connection.getInputStream()) {
                return new JSONObject(new String(ScanHttp.readBounded(input, 4096), StandardCharsets.UTF_8));
            }
        } finally { connection.disconnect(); }
    }

    void awaitApproval(Consumer<String> onCode) throws IOException {
        if (token != null) return;
        try {
            if (requestId == null) {
                JSONObject registered = post("request", new JSONObject().put("claim", claim).put("device", "native"));
                requestId = registered.getString("request_id");
                if (!requestId.matches("[a-f0-9]{32}")) throw new IOException("Invalid pairing request");
            }
            onCode.accept(requestId.substring(0, 8).toUpperCase(java.util.Locale.ROOT));
            long deadline = android.os.SystemClock.elapsedRealtime() + 5 * 60 * 1000;
            while (android.os.SystemClock.elapsedRealtime() < deadline) {
                if (Thread.currentThread().isInterrupted()) throw new IOException("Pairing interrupted");
                JSONObject result = post("poll", new JSONObject().put("request_id", requestId).put("claim", claim));
                if ("approved".equals(result.getString("status"))) {
                    String id = result.getString("session_id");
                    String secret = result.getString("token");
                    if (!ScanTransfer.sessionId(id) || !ScanTransfer.token(secret)) throw new IOException("Invalid pairing receipt");
                    sessionId = id;
                    token = secret;
                    return;
                }
                Thread.sleep(2000);
            }
            throw new Expired();
        } catch (JSONException error) {
            throw new IOException("Invalid pairing response");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IOException("Pairing interrupted");
        }
    }

    String sessionId() { return sessionId; }
    ScanHttp transport() { return new ScanHttp(sessionId, token); }
}

