package pl.venom.xr;

import java.io.*;
import java.util.*;

public final class ScanTransferTest {
    private static void equal(Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(actual);
    }

    private interface Checked { void run() throws IOException; }
    private static void rejected(Checked action) throws IOException {
        try { action.run(); throw new AssertionError("Expected refusal"); }
        catch (IOException expected) {}
    }

    private static final class Server implements ScanTransfer.Transport {
        final List<byte[]> chunks = new ArrayList<>();
        int received, writes, commits;
        String id = "scan-123", source = "quest", state = "open", digest;
        boolean failReadAfterCommit, badReceipt, failSecond;
        @Override public ScanTransfer.View read() throws IOException {
            if (failReadAfterCommit && digest != null) {
                failReadAfterCommit = false;
                throw new IOException("lost final response");
            }
            return view();
        }
        private ScanTransfer.View view() {
            return new ScanTransfer.View(id, source, state, digest == null ? "awaiting" : "ready",
                chunks.size(), received, badReceipt ? "bad-hash" : digest, digest == null ? -1 : chunks.size(),
                digest == null ? null : "map", digest == null ? null : "map-native", digest == null ? null : "r1");
        }
        @Override public ScanTransfer.View chunk(int seq, byte[] bytes, String hash) throws IOException {
            writes++;
            equal(CatalogLabel.sha256(bytes), hash);
            if (seq == 1 && failSecond) { failSecond = false; throw new IOException("lost connection"); }
            if (seq < chunks.size()) {
                if (!Arrays.equals(chunks.get(seq), bytes)) throw new IOException("conflict");
            } else {
                equal(chunks.size(), seq);
                chunks.add(bytes);
                received += bytes.length;
            }
            return view();
        }
        @Override public ScanTransfer.View commit(int count, String hash) throws IOException {
            commits++;
            equal(chunks.size(), count);
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            for (byte[] part : chunks) data.write(part);
            equal(CatalogLabel.sha256(data.toByteArray()), hash);
            digest = hash;
            return view();
        }
    }

    private static ScanTransfer.View upload(Server server, byte[] bytes) throws IOException {
        return ScanTransfer.upload("scan-123", bytes, server, (sent, total) -> {
            equal(bytes.length, total);
            if (sent <= 0 || sent > total) throw new AssertionError(sent);
        });
    }

    public static void main(String[] args) throws IOException {
        equal(true, ScanTransfer.sessionId("scan-123"));
        equal(false, ScanTransfer.sessionId("scan/other"));
        equal(false, ScanTransfer.token("token?secret"));
        equal(true, ScanTransfer.token("smx2_" + String.join("", Collections.nCopies(43, "a"))));
        byte[] bytes = new byte[ScanTransfer.CHUNK_BYTES + 19];
        new Random(12).nextBytes(bytes);
        Server server = new Server();
        server.failSecond = true;
        rejected(() -> upload(server, bytes));
        equal(1, server.chunks.size());
        equal(0, server.commits);
        byte[] other = bytes.clone();
        other[0]++;
        rejected(() -> upload(server, other));
        equal(0, server.commits);
        server.failReadAfterCommit = true;
        rejected(() -> upload(server, bytes));
        equal(1, server.commits);
        equal(2, server.chunks.size());
        int calls = server.writes;
        ScanTransfer.View confirmed = upload(server, bytes);
        equal("map-native", confirmed.mapId);
        equal("r1", confirmed.revision);
        equal(calls, server.writes);
        equal(1, server.commits);
        rejected(() -> upload(server, other));
        server.badReceipt = true;
        rejected(() -> upload(server, bytes));
        Server closed = new Server();
        closed.state = "finished";
        try { upload(closed, bytes); throw new AssertionError("Expected closed session"); }
        catch (ScanTransfer.Closed expected) {}
        server.state = "cancelled";
        try { upload(server, bytes); throw new AssertionError("Expected cancelled session"); }
        catch (ScanTransfer.Closed expected) {}
        equal(0, closed.writes);
        Server wrong = new Server();
        wrong.source = "usb";
        rejected(() -> upload(wrong, bytes));
        equal(0, wrong.writes);
        wrong.source = "quest";
        wrong.id = "different";
        rejected(() -> upload(wrong, bytes));
        rejected(() -> upload(new Server(), new byte[0]));
        System.out.println("Native Quest scan transfer PASS");
    }
}
