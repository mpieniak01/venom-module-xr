package pl.venom.xr;

import java.io.IOException;
import java.util.Arrays;

/** Byte-exact, replay-safe transfer to a single operator-created Quest scan session. */
final class ScanTransfer {
    static final int CHUNK_BYTES = 1024 * 1024;
    static final int MAP_BYTES = 32 * CHUNK_BYTES;

    private ScanTransfer() {}

    static final class Closed extends IOException {}

    interface Transport {
        View read() throws IOException;
        View chunk(int seq, byte[] bytes, String sha256) throws IOException;
        View commit(int count, String sha256) throws IOException;
    }
    interface Progress { void sent(int bytes, int total); }

    static final class View {
        final String sessionId, source, sessionStatus, status, sha256, format, mapId, revision;
        final int nextSeq, receivedBytes, chunkCount;
        View(String sessionId, String source, String sessionStatus, String status,
             int nextSeq, int receivedBytes, String sha256, int chunkCount,
             String format, String mapId, String revision) {
            this.sessionId = sessionId;
            this.source = source;
            this.sessionStatus = sessionStatus;
            this.status = status;
            this.nextSeq = nextSeq;
            this.receivedBytes = receivedBytes;
            this.sha256 = sha256;
            this.chunkCount = chunkCount;
            this.format = format;
            this.mapId = mapId;
            this.revision = revision;
        }
    }

    static boolean sessionId(String value) {
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,63}");
    }

    static boolean token(String value) {
        return value != null && value.matches("smx2_[A-Za-z0-9_-]{43}");
    }

    private static boolean mapId(String value) {
        return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}");
    }

    private static void check(View view, String sessionId) throws IOException {
        if (view == null || !sessionId.equals(view.sessionId) || !"quest".equals(view.source)
                || !Arrays.asList("open", "finalizing", "finished", "cancelled").contains(view.sessionStatus)
                || view.nextSeq < 0 || view.nextSeq > 128
                || view.receivedBytes < 0 || view.receivedBytes > MAP_BYTES)
            throw new IOException("Invalid transfer receipt");
        if ("cancelled".equals(view.sessionStatus) || (view.sha256 == null && !"open".equals(view.sessionStatus)))
            throw new Closed();
    }

    private static void verify(View view, String sessionId, String digest, int count, int size) throws IOException {
        check(view, sessionId);
        if (!digest.equals(view.sha256) || view.chunkCount != count
                || view.nextSeq != count || view.receivedBytes != size || !"map".equals(view.format)
                || "cancelled".equals(view.sessionStatus)
                || !Arrays.asList("ready", "published").contains(view.status)
                || !mapId(view.mapId) || !mapId(view.revision))
            throw new IOException("Conflicting transfer receipt");
    }

    private static void interrupted() throws IOException {
        if (Thread.currentThread().isInterrupted()) throw new IOException("Transfer interrupted");
    }

    static View upload(String sessionId, byte[] bytes, Transport transport, Progress progress) throws IOException {
        if (!sessionId(sessionId) || bytes.length == 0 || bytes.length > MAP_BYTES)
            throw new IOException("Invalid map or session");
        interrupted();
        String digest = CatalogLabel.sha256(bytes);
        int count = (bytes.length + CHUNK_BYTES - 1) / CHUNK_BYTES;
        View before = transport.read();
        check(before, sessionId);
        if (before.sha256 != null) {
            verify(before, sessionId, digest, count, bytes.length);
            progress.sent(bytes.length, bytes.length);
            return before;
        }
        // Replay the complete prefix. The server checks previously staged hashes.
        for (int seq = 0; seq < count; seq++) {
            interrupted();
            int sent = Math.min((seq + 1) * CHUNK_BYTES, bytes.length);
            byte[] part = Arrays.copyOfRange(bytes, seq * CHUNK_BYTES, sent);
            View accepted = transport.chunk(seq, part, CatalogLabel.sha256(part));
            check(accepted, sessionId);
            if (!"open".equals(accepted.sessionStatus) || accepted.nextSeq < seq + 1
                    || accepted.receivedBytes < sent || accepted.receivedBytes > bytes.length
                    || accepted.sha256 != null)
                throw new IOException("Conflicting chunk receipt");
            progress.sent(sent, bytes.length);
        }
        interrupted();
        View staged = transport.read();
        check(staged, sessionId);
        if (!"open".equals(staged.sessionStatus) || staged.nextSeq != count
                || staged.receivedBytes != bytes.length || staged.sha256 != null)
            throw new IOException("Conflicting staged transfer");
        interrupted();
        verify(transport.commit(count, digest), sessionId, digest, count, bytes.length);
        interrupted();
        View confirmed = transport.read();
        verify(confirmed, sessionId, digest, count, bytes.length);
        return confirmed;
    }
}
