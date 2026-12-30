package pl.venom.xr;

import java.io.EOFException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.security.cert.CertificateException;
import java.security.cert.CertPathValidatorException;
import java.util.List;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.SSLPeerUnverifiedException;

public final class QuestSessionTest {
    private static void check(boolean passed) {
        if (!passed) throw new AssertionError();
    }

    private static final List<String> SCOPES = List.of("local", "private", "operator");
    private static final List<String> PROFILES = List.of("stereo_640", "stereo_1280", "rgb_640", "rgb_1280");

    private static void tlsFailures() {
        SSLHandshakeException reset = new SSLHandshakeException("I/O error during system call, Connection reset by peer");
        check(QuestSession.retryableTls(reset));
        check(QuestSession.retryableTls(new SSLException("TLS write failed", new SocketException("Broken pipe"))));
        check(QuestSession.retryableTls(new SSLException(new EOFException())));
        check(QuestSession.retryableTls(new SSLException(new SocketTimeoutException())));
        check(QuestSession.retryableTls(new SSLException("Socket closed")));
        check(!QuestSession.retryableTls(new SSLException("Unsupported TLS protocol")));
        check(!QuestSession.retryableTls(new SSLHandshakeException("Trust anchor not found for certification path")));
        check(!QuestSession.retryableTls(new SSLPeerUnverifiedException("Hostname mismatch")));
        SSLHandshakeException certificate = new SSLHandshakeException("Connection reset");
        certificate.initCause(new CertificateException("Certificate verification failed"));
        check(!QuestSession.retryableTls(certificate));
        SSLHandshakeException certPath = new SSLHandshakeException("TLS handshake failed");
        certPath.initCause(new CertPathValidatorException("Certificate rejected", new SocketException("Connection reset")));
        check(!QuestSession.retryableTls(certPath));
    }

    public static void main(String[] args) {
        tlsFailures();
        for (QuestSession.Scope scope : QuestSession.Scope.values()) {
            for (QuestSession.Profile profile : QuestSession.Profile.values()) {
                QuestSession session = new QuestSession(scope, profile);
                check(!session.ready());
                check(session.bodyLimit() == 0);
                check(!session.allowsOperatorProfileControl());
                check(session.requestedOperatorProfile("stereo_1280") == null);
                check((session.viewKey != null) == (scope == QuestSession.Scope.PRIVATE));
                check(session.viewKey == null || session.viewKey.matches("[a-f0-9]{32}"));
                check(!session.id.equals(new QuestSession(scope, profile).id));
                check(profile.size == (profile.wire.endsWith("640") ? 640 : 1280));
                check(profile.stereo == profile.wire.startsWith("stereo"));
                check(!session.negotiate(0, SCOPES, PROFILES, 2000));
                check(!session.negotiate(2, SCOPES, PROFILES, 2000));
                check(!session.negotiate(1, List.of(), PROFILES, 2000));
                check(!session.negotiate(1, SCOPES, List.of(), 2000));
                check(!session.negotiate(1, SCOPES, PROFILES, 0));
                check(!session.ready());
                check(session.negotiate(1, SCOPES, PROFILES, Integer.MAX_VALUE));
                check(session.bodyLimit() == QuestSession.MAX_BODY_BYTES);
                check(session.negotiate(1, SCOPES, PROFILES, 2048));
                check(session.bodyLimit() == 2048);
                boolean operatorStereo = scope == QuestSession.Scope.OPERATOR && profile.stereo;
                check(session.allowsOperatorProfileControl() == operatorStereo);
                check(session.requestedOperatorProfile("stereo_640") == (operatorStereo ? QuestSession.Profile.STEREO_640 : null));
                check(session.requestedOperatorProfile("stereo_1280") == (operatorStereo ? QuestSession.Profile.STEREO_1280 : null));
                check(session.requestedOperatorProfile("rgb_1280") == null);
                check(session.requestedOperatorProfile("unknown") == null);
                check(session.retryDelay(100) == 500);
                check(!session.ready() && session.bodyLimit() == 0);
                check(session.retryDelay(600) == 1000);
                check(session.retryDelay(1600) == 2000);
                check(session.retryDelay(3600) == 4000);
                check(session.retryDelay(7600) == 4000);
                check(!session.retryExpired(20_099));
                check(session.retryDelay(20_099) == 1);
                check(session.retryExpired(20_100));
                check(session.retryDelay(20_100) < 0);
                check(session.negotiate(1, SCOPES, PROFILES, 2048));
                session.recovered();
                check(!session.retryExpired(40_000));
                check(session.retryDelay(40_001) == 500);
                session.close();
                check(!session.ready());
                check(!session.allowsOperatorProfileControl());
                check(session.requestedOperatorProfile("stereo_1280") == null);
                check(!session.negotiate(1, SCOPES, PROFILES, 2048));
                check(session.retryDelay(40_002) < 0);
            }
        }
        QuestSession first = new QuestSession(QuestSession.Scope.PRIVATE, QuestSession.Profile.RGB_640);
        QuestSession second = new QuestSession(QuestSession.Scope.PRIVATE, QuestSession.Profile.RGB_1280);
        check(!first.viewKey.equals(second.viewKey));
        System.out.println("Quest session scope, negotiated profiles, TLS retry and revocation checks passed");
    }
}
