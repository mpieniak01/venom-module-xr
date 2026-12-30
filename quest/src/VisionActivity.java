package pl.venom.xr;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.widget.*;

/** Native camera mode. Never starts the robot service or browser bridge. */
public final class VisionActivity extends Activity {
    static final String PERMISSION = "horizonos.permission.HEADSET_CAMERA";
    private ImageView image;
    private Button toggle;
    private Spinner audience, quality;
    private TextView code, status;
    private QuestCameras cameras;
    private boolean resumed, requested, closing;
    private final Runnable expire = () -> clearImage(getString(R.string.stale));
    private final BroadcastReceiver sleep = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction()) && cameras != null)
                stop(getString(R.string.stopped));
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout panel = new LinearLayout(this);
        panel.setBackgroundColor(0xff09192d);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        status = new TextView(this);
        status.setTextSize(19);
        status.setGravity(Gravity.CENTER);
        status.setText(R.string.stopped);
        image = new ImageView(this);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        toggle = new Button(this);
        toggle.setText(R.string.restart);
        toggle.setOnClickListener(v -> {
            if (cameras == null) start();
            else stop(getString(R.string.stopped));
        });
        code = new TextView(this);
        code.setGravity(Gravity.CENTER);
        code.setTextSize(20);
        code.setTypeface(android.graphics.Typeface.MONOSPACE);
        code.setSaveEnabled(false);

        audience = spinner(R.string.scope_local, R.string.scope_private, R.string.scope_operator);
        quality = spinner(R.string.stereo_640, R.string.stereo_1280, R.string.rgb_640, R.string.rgb_1280);
        // Always open without any sharing permission, even after recreation.
        audience.setSaveEnabled(false);
        quality.setSaveEnabled(false);
        panel.addView(label(R.string.audience));
        panel.addView(audience);
        panel.addView(label(R.string.profile));
        panel.addView(quality);
        panel.addView(code);
        panel.addView(status);
        panel.addView(image,new LinearLayout.LayoutParams(-1,0,1));

        Button back = new Button(this);
        back.setText(R.string.back);
        back.setOnClickListener(v -> finish());
        LinearLayout bar = new LinearLayout(this);
        bar.addView(toggle);
        bar.addView(back);
        panel.addView(bar);
        setContentView(panel);
        registerReceiver(sleep, new IntentFilter(Intent.ACTION_SCREEN_OFF));
    }

    private TextView label(int text) {
        TextView view = new TextView(this);
        view.setText(text);
        return view;
    }

    private Spinner spinner(int... choices) {
        Spinner spinner = new Spinner(this);
        String[] labels = new String[choices.length];
        for (int i=0; i<choices.length; i++) labels[i] = getString(choices[i]);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this,
            android.R.layout.simple_spinner_item, labels);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        return spinner;
    }

    @Override public void onResume() {
        super.onResume();
        resumed = true;
    }

    private void start() {
        if (!resumed || requested || closing || cameras != null) return;
        if (checkSelfPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) {
            requested = true;
            requestPermissions(new String[]{PERMISSION},1);
            return;
        }
        QuestSession.Scope scope = QuestSession.Scope.values()[audience.getSelectedItemPosition()];
        QuestSession.Profile profile = QuestSession.Profile.values()[quality.getSelectedItemPosition()];
        toggle.setText(R.string.stop);
        status.setText(R.string.checking_server);
        audience.setEnabled(false);
        quality.setEnabled(false);
        cameras = new QuestCameras(this, new QuestSession(scope, profile));
    }

    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results) {
        super.onRequestPermissionsResult(code,names,results);
        if (code != 1) return;
        requested = false;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED)
            status.setText(R.string.permission_ready);
        else status.setText(R.string.permission);
    }

    void ready(QuestCameras source, QuestSession session) {
        runOnUiThread(() -> {
            if (source != cameras || !resumed) return;
            status.setText(R.string.starting);
            code.setText(session.viewKey == null ? "" : getString(R.string.private_code,
                session.viewKey.replaceAll("(.{4})(?!$)", "$1 ")));
        });
    }

    void switchProfile(QuestCameras source, QuestSession.Profile profile) {
        runOnUiThread(() -> {
            if (source != cameras || !resumed || !profile.stereo ||
                audience.getSelectedItemPosition() != QuestSession.Scope.OPERATOR.ordinal() ||
                !QuestSession.Profile.values()[quality.getSelectedItemPosition()].stereo) return;
            clearImage(getString(R.string.checking_server));
            source.close(() -> runOnUiThread(() -> {
                if (source != cameras || !resumed) return;
                cameras = null;
                quality.setSelection(profile.ordinal());
                start();
            }));
        });
    }

    void render(QuestCameras source, VisionResult result, int sequence, long time) {
        runOnUiThread(() -> {
            if (source != cameras || !resumed) return;
            if (checkSelfPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) {
                stop(getString(R.string.permission));
                return;
            }
            String depth = result.center > 0 ? getString(R.string.center,result.center)
                : getString(R.string.missing);
            status.setText(getString(R.string.stats,sequence,time,depth));
            image.setImageBitmap(result.preview);
            image.removeCallbacks(expire);
            image.postDelayed(expire,Math.max(0,1800-time));
            if (sequence <= 12 || sequence % 30 == 0 || !(result.center > 0))
                Log.i("VenomVision","frame=" + sequence + " ms=" + time + " profile=" + QuestSession.Profile.values()[quality.getSelectedItemPosition()].wire
                    + " " + result.diagnostics);
        });
    }

    void retrying(QuestCameras source) {
        runOnUiThread(() -> {
            if (source == cameras && resumed) clearImage(getString(R.string.retrying_network));
        });
    }

    void error(QuestCameras source,String why) {
        runOnUiThread(() -> {
            if (cameras == source) stop(why);
        });
    }

    private void clearImage(String why) {
        image.removeCallbacks(expire);
        image.setImageDrawable(null);
        status.setText(why);
    }

    private void stop(String why) {
        QuestCameras previous = cameras;
        cameras = null;
        if (previous != null) {
            closing = true;
            toggle.setEnabled(false);
            previous.close(() -> runOnUiThread(() -> {
                closing = false;
                toggle.setEnabled(true);
            }));
        }
        audience.setEnabled(true);
        quality.setEnabled(true);
        code.setText("");
        clearImage(why);
        toggle.setText(R.string.restart);
        Log.i("VenomVision",why);
    }

    @Override protected void onPause() {
        resumed = false;
        if (cameras != null) stop(getString(R.string.stopped));
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (cameras != null) stop(getString(R.string.stopped));
        unregisterReceiver(sleep);
        super.onDestroy();
    }
}
