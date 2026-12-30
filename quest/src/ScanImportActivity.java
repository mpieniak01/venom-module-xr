package pl.venom.xr;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ProviderInfo;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.*;
import java.io.*;
import javax.net.ssl.SSLException;

/** Receives one saved map under the scanner's temporary read URI grant. */
public final class ScanImportActivity extends Activity {
    private static final String SCANNER = "pl.venom.xr.scan";
    private static final String AUTHORITY = SCANNER + ".maps";
    private TextView status;
    private Button send;
    private EditText session, token;
    private Thread worker;
    private Uri map;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        map = source(getIntent());
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setPadding(24, 24, 24, 24);
        status = new TextView(this);
        status.setTextSize(20);
        status.setText(map == null ? R.string.scan_invalid : R.string.scan_pair);
        panel.addView(status);
        if (map != null) {
            TextView filename = new TextView(this);
            filename.setText(map.getLastPathSegment());
            panel.addView(filename);
            session = new EditText(this);
            session.setHint(R.string.scan_session);
            session.setSingleLine(true);
            session.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            session.setSaveEnabled(false);
            panel.addView(session, -1, -2);
            token = new EditText(this);
            token.setHint(R.string.scan_token);
            token.setSingleLine(true);
            token.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            token.setSaveEnabled(false);
            token.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            panel.addView(token, -1, -2);
            send = new Button(this);
            send.setText(R.string.scan_send);
            send.setOnClickListener(v -> upload());
            panel.addView(send);
        }
        Button back = new Button(this);
        back.setText(R.string.back);
        back.setOnClickListener(v -> finish());
        panel.addView(back);
        Button menu = new Button(this);
        menu.setText(R.string.scan_menu);
        menu.setOnClickListener(v -> {
            startActivity(new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP));
            finish();
        });
        panel.addView(menu);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(panel);
        setContentView(scroll);
    }

    private Uri source(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())
                || !"application/json".equals(intent.getType())) return null;
        Uri uri = intent.getData();
        if (uri == null || !"content".equals(uri.getScheme()) || !AUTHORITY.equals(uri.getAuthority())
                || uri.getEncodedPath() == null || !uri.getEncodedPath().matches("/quest-[a-f0-9]{32}\\.json")
                || uri.getEncodedQuery() != null || uri.getEncodedFragment() != null) return null;
        ProviderInfo provider = getPackageManager().resolveContentProvider(AUTHORITY, 0);
        if (provider == null || !SCANNER.equals(provider.packageName) || provider.exported
                || !provider.grantUriPermissions) return null;
        return uri;
    }

    private void upload() {
        if (worker != null) return;
        String id = session.getText().toString().trim();
        String secret = token.getText().toString().trim();
        if (!ScanTransfer.sessionId(id) || !ScanTransfer.token(secret)) {
            status.setText(R.string.scan_pair_invalid);
            return;
        }
        send.setEnabled(false);
        session.setEnabled(false);
        token.setEnabled(false);
        status.setText(R.string.scan_sending);
        worker = new Thread(() -> {
            try {
                byte[] bytes;
                try (InputStream input = getContentResolver().openInputStream(map)) {
                    bytes = ScanHttp.readBounded(input, ScanTransfer.MAP_BYTES);
                }
                ScanTransfer.View receipt = ScanTransfer.upload(id, bytes, new ScanHttp(id, secret),
                    (sent, total) -> update(() -> status.setText(getString(R.string.scan_progress, sent, total))));
                update(() -> {
                    worker = null;
                    token.setText("");
                    status.setText(getString(R.string.scan_received, receipt.mapId, receipt.revision));
                });
            } catch (IOException | SecurityException error) {
                update(() -> {
                    worker = null;
                    send.setEnabled(true);
                    session.setEnabled(true);
                    token.setEnabled(true);
                    status.setText(error instanceof SSLException ? R.string.cert : R.string.scan_failed);
                });
            }
        }, "quest-map-upload");
        worker.start();
    }

    private void update(Runnable change) {
        runOnUiThread(() -> { if (!isFinishing() && !isDestroyed()) change.run(); });
    }

    @Override public void onDestroy() {
        if (worker != null) worker.interrupt();
        super.onDestroy();
    }
}
