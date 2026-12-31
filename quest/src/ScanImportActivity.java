package pl.venom.xr;

import android.app.Activity;
import android.content.Intent;
import android.content.ContentResolver;
import android.content.pm.ProviderInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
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
    private UploadTask task;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        Uri map = source(getIntent());
        UploadTask retained = (UploadTask) getLastNonConfigurationInstance();
        if (map != null) task = retained != null && map.equals(retained.map)
            ? retained : new UploadTask(getApplicationContext().getContentResolver(), map);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setPadding(24, 24, 24, 24);
        status = new TextView(this);
        status.setTextSize(20);
        status.setText(map == null ? R.string.scan_invalid : R.string.scan_pair);
        panel.addView(status);
        if (map != null) {
            send = new Button(this);
            send.setText(R.string.retry);
            send.setOnClickListener(v -> task.start());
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
        if (task != null) {
            task.listener = this::render;
            if (retained == null || task != retained) task.start();
            else render();
        }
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

    private void render() {
        status.setText(getString(task.message, task.args));
        send.setEnabled(task.worker == null && !task.completed);
    }

    @Override public Object onRetainNonConfigurationInstance() {
        return task;
    }

    @Override public void onDestroy() {
        if (task != null) {
            task.listener = null;
            if (!isChangingConfigurations() && task.worker != null) task.worker.interrupt();
        }
        super.onDestroy();
    }

    /** Retained across configuration changes. UI state and callbacks are confined to the main thread. */
    private static final class UploadTask {
        private final ContentResolver resolver;
        private final Uri map;
        private final Handler main = new Handler(Looper.getMainLooper());
        private ScanPairing pairing = new ScanPairing();
        private Thread worker;
        private boolean completed;
        private int message = R.string.scan_pair;
        private Object[] args = new Object[0];
        private Runnable listener;

        UploadTask(ContentResolver resolver, Uri map) {
            this.resolver = resolver;
            this.map = map;
        }

        private void show(int text, Object... values) {
            message = text;
            args = values;
            if (listener != null) listener.run();
        }

        void start() {
            if (worker != null || completed) return;
            worker = new Thread(this::upload, "quest-map-upload");
            show(R.string.scan_pair);
            worker.start();
        }

        private void upload() {
            try {
                byte[] bytes;
                try (InputStream input = resolver.openInputStream(map)) {
                    bytes = ScanHttp.readBounded(input, ScanTransfer.MAP_BYTES);
                }
                pairing.awaitApproval(code -> main.post(() -> show(R.string.scan_pair_code, code)));
                main.post(() -> show(R.string.scan_sending));
                ScanTransfer.upload(pairing.sessionId(), bytes, pairing.transport(),
                    (sent, total) -> main.post(() -> show(R.string.scan_progress, sent, total)));
                main.post(() -> {
                    worker = null;
                    completed = true;
                    show(R.string.scan_received_simple);
                });
            } catch (IOException | SecurityException error) {
                main.post(() -> {
                    worker = null;
                    if (error instanceof ScanPairing.Expired || error instanceof ScanHttp.Denied
                            || error instanceof ScanTransfer.Closed) pairing = new ScanPairing();
                    show(error instanceof SSLException ? R.string.cert : R.string.scan_failed);
                });
            }
        }
    }
}
