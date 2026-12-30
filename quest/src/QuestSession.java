package pl.venom.xr;

import java.util.Collection;
import java.util.UUID;

/** A single explicit consent; changing quality or audience needs a new session. */
final class QuestSession {
    static final int MAX_BODY_BYTES = 12 * 1024 * 1024;
    static final long RETRY_WINDOW_MS = 20_000;

    enum Scope {
        LOCAL("local"), PRIVATE("private"), OPERATOR("operator");

        final String wire;
        Scope(String wire) { this.wire = wire; }
    }

    enum Profile {
        STEREO_640("stereo_640", 640, true),
        STEREO_1280("stereo_1280", 1280, true),
        RGB_640("rgb_640", 640, false),
        RGB_1280("rgb_1280", 1280, false);

        final String wire;
        final int size;
        final boolean stereo;
        Profile(String wire, int size, boolean stereo) {
            this.wire = wire;
            this.size = size;
            this.stereo = stereo;
        }
    }

    final Scope scope;
    final Profile profile;
    final String id = UUID.randomUUID().toString();
    final String viewKey;
    private boolean closed;
    private int bodyLimit;
    private long failedSince = -1;
    private int retryCount;

    QuestSession(Scope scope, Profile profile) {
        this.scope = scope;
        this.profile = profile;
        viewKey = scope == Scope.PRIVATE ? UUID.randomUUID().toString().replace("-", "") : null;
    }

    synchronized boolean negotiate(int version, Collection<String> scopes,
                                   Collection<String> profiles, int maxBodyBytes) {
        bodyLimit = 0;
        if (closed || version != 1 || maxBodyBytes <= 0 ||
            !scopes.contains(scope.wire) || !profiles.contains(profile.wire)) return false;
        bodyLimit = Math.min(maxBodyBytes, MAX_BODY_BYTES);
        return true;
    }

    synchronized boolean ready() { return !closed && bodyLimit > 0; }

    synchronized int bodyLimit() { return ready() ? bodyLimit : 0; }

    synchronized long retryDelay(long now) {
        bodyLimit = 0;
        if (closed) return -1;
        if (failedSince < 0) failedSince = now;
        long remaining = RETRY_WINDOW_MS - (now - failedSince);
        if (remaining <= 0) return -1;
        long delay = Math.min(4_000L, 500L << Math.min(retryCount++, 3));
        return Math.min(delay, remaining);
    }

    synchronized boolean retryExpired(long now) {
        return failedSince >= 0 && now - failedSince >= RETRY_WINDOW_MS;
    }

    synchronized void recovered() {
        failedSince = -1;
        retryCount = 0;
    }

    synchronized void close() {
        closed = true;
        bodyLimit = 0;
    }
}
