package pl.venom.xr;

import java.io.*;
import java.net.URI;
import static java.nio.charset.StandardCharsets.ISO_8859_1;

// No host or credentials required. An attempt to contact an upstream fails this test.
final class Site { static final String ORIGIN = "invalid://offline"; }

public final class RelayTest {
    private static final String HOST = "Host: 127.0.0.1:31000\r\n";
    private static final String SAME = "Origin: http://127.0.0.1:31000\r\nSec-Fetch-Site: same-origin\r\n";
    private static int checks;
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Check " + (checks + 1));
        checks++;
    }

    private static String request(Relay r, String line, String headers, int code) throws Exception {
        byte[] raw = (line + " HTTP/1.1\r\n" + headers + "\r\n").getBytes(ISO_8859_1);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        r.handle(new ByteArrayInputStream(raw), out, () -> {throw new AssertionError("Network");});
        String result = out.toString("ISO-8859-1");
        check(result.startsWith("HTTP/1.1 " + code + " "));
        return result;
    }

    public static void main(String[] args) throws Exception {
        Relay relay = new Relay(31000, path -> new ByteArrayInputStream(path.getBytes(ISO_8859_1)));
        String old = URI.create(relay.ticket()).getPath();
        String path = URI.create(relay.ticket()).getPath();
        request(relay,"GET " + old, HOST,403);
        request(relay,"GET " + path,"Host: elsewhere\r\n",400);
        String redirect = request(relay,"GET " + path,HOST,302);
        check(redirect.contains("Location: /xr?quest=1\r\n"));
        check(redirect.contains("HttpOnly; SameSite=Strict"));
        String auth = HOST + "Cookie: " + redirect.split("Set-Cookie: ")[1].split(";")[0] + "\r\n";
        request(relay,"GET " + path,HOST,403);
        request(relay,"GET /xr?quest=1",HOST,403);
        check(request(relay,"GET /xr?quest=1",auth,200).endsWith("index.html"));
        check(request(relay,"GET /panel.js",auth,200).endsWith("panel.js"));
        request(relay,"GET /api/v1/rider/config",HOST,403);
        request(relay,"POST /xr/telemetry",auth,403);
        request(relay,"POST /xr/telemetry",auth+SAME.replace("31000","31001"),403);
        request(relay,"POST /xr/telemetry",auth+SAME.replace("same-origin","cross-site"),403);
        request(relay,"POST /xr/telemetry",auth+SAME+"Content-Length: 1048577\r\n",413);
        request(relay,"POST /xr/telemetry",auth+SAME+"Transfer-Encoding: chunked\r\n",400);
        request(relay,"DELETE /api/loona/v1/reservation",auth+SAME,404);
        request(relay,"GET /api/v1/rider/../config",auth,404);
        request(relay,"GET //example.com",auth,404);
        request(relay,"GET /_next/static/x",auth,404);
        request(relay,"GET /api/loona/v1/media/%2e%2e/events",auth,404);
        String scan = "/api/vision/v1/scans/session-1/";
        String bearer = "Authorization: Bearer smx2_" + "a".repeat(43) + "\r\n";
        check(request(relay,"GET /xr?quest=1&session=session-1",auth,200).endsWith("index.html"));
        request(relay,"GET " + scan + "transfer?source=quest",auth,403);
        request(relay,"GET " + scan + "transfer?source=quest",auth+bearer,403);
        request(relay,"POST " + scan + "progress?source=quest",auth+SAME,403);
        request(relay,"POST " + scan + "chunks?source=quest&seq=0",auth+SAME+bearer,400);
        request(relay,"POST " + scan + "chunks?source=quest&seq=0",auth+SAME+bearer+"Content-Type: application/octet-stream\r\n",400);
        request(relay,"POST " + scan + "chunks?source=quest&seq=0",auth+SAME+bearer+"Content-Type: application/octet-stream\r\nX-Chunk-SHA256: "+"a".repeat(64)+"\r\nContent-Length: 1048577\r\n",413);
        String pairing = "/api/vision/v1/scans/quest-pairing/";
        check(Relay.allowed("POST", pairing + "request"));
        check(Relay.allowed("POST", pairing + "poll"));
        check(!Relay.allowed("POST", pairing + "approve"));
        check(!Relay.allowed("GET", pairing + "requests"));
        request(relay,"POST " + pairing + "request",auth,403);
        request(relay,"POST " + pairing + "poll",auth+SAME+"Content-Length: 4097\r\n",400);
        check(Relay.allowed("GET",scan+"transfer?source=quest"));
        check(Relay.allowed("POST",scan+"progress?source=quest"));
        check(Relay.allowed("POST",scan+"chunks?source=quest&seq=127"));
        check(Relay.allowed("POST",scan+"commit?source=quest"));
        check(!Relay.allowed("POST",scan+"chunks?source=quest&seq=128"));
        check(!Relay.allowed("POST",scan+"chunks?source=quest&seq=-1"));
        check(!Relay.allowed("POST",scan+"chunks?source=quest&seq=0&token=bad"));
        check(!Relay.allowed("GET",scan+"transfer?source=usb"));
        check(!Relay.allowed("GET",scan+"transfer?source=quest&source=usb"));
        check(!Relay.allowed("POST",scan+"finish?source=quest"));
        check(!Relay.allowed("POST",scan+"cancel?source=quest"));
        check(!Relay.allowed("POST",scan+"transfer-token?source=quest"));
        check(!Relay.allowed("POST",scan+"map?source=quest"));
        for (String endpoint : new String[]{"finish", "cancel", "transfer-token", "map"}) {
            try {
                Relay.scan("POST", scan + endpoint + "?source=quest");
                throw new AssertionError("Native scanner operator route permitted");
            } catch (IOException expected) {
                check("Scanner route denied".equals(expected.getMessage()));
            }
        }
        try {
            Relay.scan("GET", scan + "transfer?source=usb");
            throw new AssertionError("Native scanner wrong source permitted");
        } catch (IOException expected) {
            check("Scanner route denied".equals(expected.getMessage()));
        }
        check(!Relay.allowed("GET","/api/vision/v1/scans/../transfer?source=quest"));
        check(!Relay.allowed("POST","/api/vision/v1/scans/id%2Fbad/commit?source=quest"));
        check(Relay.allowed("POST","/xr/supervision"));
        check(Relay.allowed("GET","/api/v1/rider/status?section=motion"));
        check(Relay.allowed("GET","/api/v1/rider/camera/raw"));
        check(Relay.allowed("POST","/api/v1/rider/control"));
        check(Relay.allowed("POST","/api/vision/v1/live"));
        check(!Relay.allowed("GET","/api/vision/v1/quest/capabilities"));
        check(!Relay.allowed("POST","/api/vision/v1/quest/live"));
        check(!Relay.allowed("POST","/api/vision/v1/quest/stop"));
        try {
            Relay.questVision(new QuestSession(QuestSession.Scope.LOCAL, QuestSession.Profile.RGB_640));
            throw new AssertionError("Native upload permitted before negotiation");
        } catch (IOException expected) {
            check("Quest capability required".equals(expected.getMessage()));
        }
        check(Relay.allowed("GET","/api/vision/v1/status"));
        check(Relay.allowed("GET","/api/v1/rider/camera/pipeline"));
        check(Relay.allowed("POST","/api/v1/rider/camera/pipeline"));
        check(Relay.allowed("PUT","/api/vision/v1/live-profile"));
        check(!Relay.allowed("PUT","/api/v1/rider/camera/pipeline"));
        check(!Relay.allowed("GET","/api/vision/v1/live"));
        check(!Relay.allowed("POST","/api/vision/v1/analyze"));
        check(Relay.allowed("POST","/api/loona/v1/media/abc-123/signal"));
        check(Relay.allowed("POST","/api/loona/v1/media/abc-123/frame"));
        check(Relay.allowed("POST","/api/loona/v1/stop"));
        check(Relay.allowed("DELETE","/api/loona/v1/media/abc-123"));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] part = "abc".getBytes(ISO_8859_1);
        Relay.forward(out, 200, "Content-Type: image/jpeg\r\n", 8, new ByteArrayInputStream(part));
        check(out.toString("ISO-8859-1").endsWith("Content-Length: 8\r\n\r\nabc"));
        out.reset();
        Relay.forward(out, 200, "", -1, new ByteArrayInputStream(part));
        check(out.toString("ISO-8859-1").endsWith("Transfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\n\r\n"));
        out.reset();
        try {
            Relay.forward(out, 200, "", -1, new InputStream() {
                public int read() throws IOException { throw new IOException("upstream reset"); }
            });
            throw new AssertionError("upstream failure lost");
        } catch (IOException expected) {
            check(!out.toString("ISO-8859-1").endsWith("0\r\n\r\n"));
        }
        System.out.println("OK: " + checks + " relay checks");
    }
}
