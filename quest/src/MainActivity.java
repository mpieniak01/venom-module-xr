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
    private Button retry;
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
        retry.setText("Spróbuj ponownie");
        retry.setOnClickListener(v -> connect());
        panel.addView(status);
        panel.addView(retry);
        setContentView(panel);
        status.setText("Venom XR");
        retry.setVisibility(Button.GONE);
        Intent intent = new Intent(this, Bridge.class);
        startForegroundService(intent);
        bound = bindService(intent, this, BIND_AUTO_CREATE);
        if (!bound) error("Otwórz ponownie Venom XR.");
    }

    @Override public void onServiceConnected(ComponentName name, IBinder binder) {
        bridge = ((Bridge.Local) binder).get();
        connect();
    }

    @Override public void onServiceDisconnected(ComponentName name) {
        bridge = null;
        error("Przerwano połączenie. Otwórz ponownie Venom XR.");
    }

    private void error(String msg) {
        status.setText("Venom XR\n" + msg);
        retry.setVisibility(bridge == null ? Button.GONE : Button.VISIBLE);
    }

    private void connect() {
        status.setText("Venom XR\nŁączę z komputerem przez Wi-Fi…");
        retry.setVisibility(Button.GONE);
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
                        error("W goglach brakuje przeglądarki Meta Quest.");
                    }
                });
            } catch (Exception e) {
                Log.w("VenomXR", "Connection failed", e);
                runOnUiThread(() -> error(e instanceof SSLException
                    ? "Nie można potwierdzić certyfikatu Venoma."
                    : "Brak połączenia. Sprawdź Wi-Fi i uruchom Venoma na komputerze."));
            }
        }).start();
    }

    @Override public void onDestroy() {
        if (bound) unbindService(this);
        super.onDestroy();
    }
}
