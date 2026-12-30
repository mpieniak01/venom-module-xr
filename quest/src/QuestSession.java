package pl.venom.xr;

import java.io.EOFException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.security.cert.CertificateException;
import java.security.cert.CertPathBuilderException;
import java.security.cert.CertPathValidatorException;
import java.util.Collection;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLPeerUnverifiedException;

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

        private static Profile operatorProfile(String wire) {
            for (Profile profile : values()) {
                if (profile.stereo && profile.wire.equals(wire)) return profile;
            }
            return null;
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

    synchronized boolean allowsOperatorProfileControl() {
        return ready() && scope == Scope.OPERATOR && profile.stereo;
    }

    synchronized Profile requestedOperatorProfile(String wire) {
        return allowsOperatorProfileControl() ? Profile.operatorProfile(wire) : null;
    }

    synchronized int bodyLimit() { return ready() ? bodyLimit : 0; }

    /** Android TLS may wrap a disconnected socket in an SSLHandshakeException. */
    static boolean retryableTls(SSLException error) {
        boolean transport = false;
        Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Throwable cause = error; cause != null && visited.add(cause); cause = cause.getCause()) {
            if (cause instanceof CertificateException || cause instanceof CertPathValidatorException ||
                cause instanceof CertPathBuilderException || cause instanceof SSLPeerUnverifiedException)
                return false;
            String message = cause.getMessage() == null ? "" : cause.getMessage().toLowerCase(Locale.ROOT);
            if (message.contains("certificate verify failed") || message.contains("certificate validation") ||
                message.contains("certpath") || message.contains("trust anchor") ||
                message.contains("certification path") || message.contains("hostname") ||
                message.contains("peer not authenticated") || message.contains("pinning")) return false;
            if (cause instanceof SocketException || cause instanceof SocketTimeoutException ||
                cause instanceof EOFException || message.contains("connection reset") ||
                message.contains("broken pipe") || message.contains("connection aborted") ||
                message.contains("connection closed") || message.contains("socket closed") ||
                message.contains("unexpected end of stream") || message.contains("unexpected eof") ||
                message.contains("read timed out") || message.contains("connection timed out")) transport = true;
        }
        return transport;
    }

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
