package pl.venom.xr;

import java.util.List;

public final class QuestSessionTest {
    private static void check(boolean passed) {
        if (!passed) throw new AssertionError();
    }

    private static final List<String> SCOPES = List.of("local", "private", "operator");
    private static final List<String> PROFILES = List.of("stereo_640", "stereo_1280", "rgb_640", "rgb_1280");

    public static void main(String[] args) {
        for (QuestSession.Scope scope : QuestSession.Scope.values()) {
            for (QuestSession.Profile profile : QuestSession.Profile.values()) {
                QuestSession session = new QuestSession(scope, profile);
                check(!session.ready());
                check(session.bodyLimit() == 0);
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
                check(!session.negotiate(1, SCOPES, PROFILES, 2048));
                check(session.retryDelay(40_002) < 0);
            }
        }
        QuestSession first = new QuestSession(QuestSession.Scope.PRIVATE, QuestSession.Profile.RGB_640);
        QuestSession second = new QuestSession(QuestSession.Scope.PRIVATE, QuestSession.Profile.RGB_1280);
        check(!first.viewKey.equals(second.viewKey));
        System.out.println("Quest session scope, negotiated profiles, retry and revocation checks passed");
    }
}
