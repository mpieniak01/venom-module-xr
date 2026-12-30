package pl.venom.xr;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.util.Log;
import android.view.Gravity;
import android.widget.*;
import javax.net.ssl.SSLException;

public final class MainActivity extends Activity implements ServiceConnection {
    private TextView status;
    private Button retry, vision;
    private boolean bound;
    private Bridge bridge;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout panel = new LinearLayout(this);
        panel.setBackgroundColor(0xff09192d);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        status = new TextView(this);
        status.setTextSize(22);
        status.setGravity(Gravity.CENTER);
        status.setTextColor(0xffffffff);
        retry = new Button(this);
        retry.setText(R.string.robots);
        retry.setOnClickListener(v -> {
            retry.setEnabled(false);
            vision.setEnabled(false);
            status.setText(R.string.connecting);
            if (bridge != null) { connect(); return; }
            Intent intent = new Intent(this, Bridge.class);
            startForegroundService(intent);
            bound = bindService(intent, this, BIND_AUTO_CREATE);
            if (!bound) error(R.string.open);
        });
        vision = new Button(this);
        vision.setText(R.string.vision);
        vision.setOnClickListener(v -> startActivity(new Intent(this, VisionActivity.class)));
        panel.addView(status);
        panel.addView(retry);
        panel.addView(vision);
        Button scanner = new Button(this);
        scanner.setText(R.string.scan_open);
        scanner.setOnClickListener(v -> {
            Intent intent = getPackageManager().getLaunchIntentForPackage("pl.venom.xr.scan");
            if (intent == null) {
                status.setText(R.string.scan_missing);
                return;
            }
            try { startActivity(intent); }
            catch (ActivityNotFoundException | SecurityException e) { status.setText(R.string.scan_missing); }
        });
        panel.addView(scanner);
        TextView hint = new TextView(this);
        hint.setGravity(Gravity.CENTER);
        hint.setText(R.string.hint);
        panel.addView(hint);
        setContentView(panel);
        status.setText("Venom XR");
    }

    @Override public void onServiceConnected(ComponentName name, IBinder binder) {
        bridge = ((Bridge.Local) binder).get();
        connect();
    }

    @Override public void onServiceDisconnected(ComponentName name) {
        bridge = null;
        error(R.string.open);
    }

    private void error(int msg) {
        status.setText(msg);
        retry.setText(R.string.retry);
        retry.setEnabled(true);
        vision.setEnabled(true);
    }

    private void connect() {
        Bridge current = bridge;
        new Thread(() -> {
            try {
                String url = current.launchUrl();
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed() || current != bridge) return;
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                            .setPackage("com.oculus.browser").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        finish();
                    } catch (ActivityNotFoundException e) {
                        error(R.string.browser);
                    }
                });
            } catch (Exception e) {
                Log.w("VenomXR", "Connection failed", e);
                runOnUiThread(() -> error(e instanceof SSLException
                    ? R.string.cert
                    : R.string.network));
            }
        }).start();
    }

    @Override public void onDestroy() {
        if (bound) unbindService(this);
        super.onDestroy();
    }
}
