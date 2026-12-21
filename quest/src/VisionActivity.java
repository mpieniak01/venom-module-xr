package pl.venom.xr;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.widget.*;

/** Native camera mode. Never starts the robot service or browser bridge. */
public final class VisionActivity extends Activity {
    private static final String PERMISSION = "horizonos.permission.HEADSET_CAMERA";
    private ImageView image;
    private Button toggle, share;
    private TextView code;
    private TextView status;
    private QuestCameras cameras;
    private boolean resumed, pending, requested;
    private final Runnable expire = () -> {
        image.setImageDrawable(null);
        status.setText(R.string.stale);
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
        share = new Button(this);
        share.setEnabled(false);
        share.setText(R.string.share);
        share.setOnClickListener(v -> {
            if (cameras == null) return;
            String key = cameras.toggleSharing();
            code.setText(key == null ? "" : key.replaceAll("(.{4})(?!$)", "$1 "));
            share.setText(key == null ? R.string.share : R.string.unshare);
        });
        Button back = new Button(this);
        back.setText(R.string.back);
        back.setOnClickListener(v -> finish());
        LinearLayout bar = new LinearLayout(this);
        bar.addView(toggle);
        bar.addView(share);
        bar.addView(back);
        panel.addView(code);
        panel.addView(status);
        panel.addView(image,new LinearLayout.LayoutParams(-1,0,1));
        panel.addView(bar);
        setContentView(panel);
        pending = state == null;
    }

    @Override public void onResume() {
        super.onResume();
        resumed = true;
        if (pending && !requested) start();
    }

    private void start() {
        pending = false;
        if (checkSelfPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) {
            requested = true;
            requestPermissions(new String[]{PERMISSION},1);
            return;
        }
        toggle.setText(R.string.stop);
        status.setText(R.string.starting);
        cameras = new QuestCameras(this);
        share.setEnabled(true);
    }

    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results) {
        super.onRequestPermissionsResult(code,names,results);
        requested = false;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED) {
            if (resumed) start();
            else pending = true;
        } else status.setText(R.string.permission);
    }

    void render(QuestCameras source, VisionResult result, int sequence, long time) {
        runOnUiThread(() -> {
            if (source != cameras) return;
            String depth = result.center > 0 ? getString(R.string.center,result.center)
                : getString(R.string.missing);
            status.setText(getString(R.string.stats,sequence,time,depth));
            image.setImageBitmap(result.preview);
            image.removeCallbacks(expire);
            image.postDelayed(expire,1800-time);
            if (sequence <= 12 || sequence % 30 == 0 || !(result.center > 0))
                Log.i("VenomVision","pair=" + sequence + " ms=" + time + " " + result.diagnostics);
        });
    }

    void error(QuestCameras source,String why) {
        runOnUiThread(() -> {
            if (cameras == source) stop(why);
        });
    }

    private void stop(String why) {
        if (cameras != null) cameras.close();
        cameras = null;
        share.setEnabled(false);
        share.setText(R.string.share);
        code.setText("");
        image.removeCallbacks(expire);
        image.setImageDrawable(null);
        status.setText(why);
        toggle.setText(R.string.restart);
        Log.i("VenomVision",why);
    }

    @Override protected void onPause() {
        resumed = false;
        if (cameras != null) stop(getString(R.string.stopped));
        super.onPause();
    }
}
