package pl.venom.xr;

import android.graphics.*;
import android.hardware.camera2.*;
import android.media.Image;
import android.media.ImageReader;
import android.os.*;
import android.provider.Settings;
import static java.nio.charset.StandardCharsets.UTF_8;
import android.util.Base64;
import android.util.Log;
import android.util.Size;
import android.view.Surface;
import org.json.*;
import java.io.ByteArrayOutputStream;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;

/** One foreground analysis session. All camera operations share a serial handler. */
final class QuestCameras {
    private static final String TAG = "VenomVision";
    private final CameraManager manager;
    private final CameraDevice[] cameras = new CameraDevice[2];
    private final ImageReader[] readers = new ImageReader[2];
    private final Stereo.PairSelector pairs = new Stereo.PairSelector();
    private final Image[] frames = new Image[2];
    private final HandlerThread thread = new HandlerThread("QuestStereo");
    private final Handler handler;
    private final ExecutorService uploader = Executors.newSingleThreadExecutor();
    private final JSONObject calibration = new JSONObject();
    private final String session = UUID.randomUUID().toString();
    private final VisionActivity screen;
    private final String deviceId;
    private volatile boolean observationCapable;
    private final Runnable timeout = () -> fail(R.string.sync);
    private volatile boolean closed, busy;
    private volatile HttpsURLConnection connection;
    private volatile String viewKey;

    String toggleSharing() {
        viewKey = viewKey == null ? UUID.randomUUID().toString().replace("-", "") : null;
        return viewKey;
    }

    private int sequence;
    private long next;

    QuestCameras(VisionActivity activity) {
        screen = activity;
        deviceId = deviceIdentity(activity);
        manager = screen.getSystemService(CameraManager.class);
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.post(() -> {
            try {
                String[] ids = new String[2];
                for (String id : manager.getCameraIdList()) {
                    CameraCharacteristics info = manager.getCameraCharacteristics(id);
                    if (metadata(info, "camera_source") != 0) continue;
                    int eye = metadata(info, "position");
                    if (eye == 0 || eye == 1) ids[eye] = id;
                }
                if (ids[0] == null || ids[1] == null) throw new IllegalStateException("Missing camera roles");
                for (int i = 0; i < 2; i++) {
                    calibration.put(i == 0 ? "left" : "right", lens(manager.getCameraCharacteristics(ids[i])));
                    open(ids[i], i);
                }
                handler.postDelayed(timeout, 8000);
            } catch (Exception e) {
                Log.w(TAG, "Stereo initialization failed", e);
                fail(R.string.unavailable);
            }
        });
    }

    private static String deviceIdentity(VisionActivity activity) {
        try {
            String androidId = Settings.Secure.getString(activity.getContentResolver(), Settings.Secure.ANDROID_ID);
            if (androidId != null && androidId.matches("[0-9a-fA-F]{1,16}") && !androidId.matches("0+"))
                return CatalogLabel.sha256(("venom.quest.camera2:" + androidId).getBytes(UTF_8));
        } catch (SecurityException unavailable) {
            // Camera analysis remains usable without a physical identity.
        }
        return null;
    }

    private static int metadata(CameraCharacteristics c, String key) {
        for (CameraCharacteristics.Key<?> k : c.getKeys()) {
            if (!k.getName().equals("com.meta.extra_metadata." + key)) continue;
            Object v = c.get(k);
            if (v instanceof Number) return ((Number)v).intValue();
            if (v instanceof byte[] && ((byte[])v).length == 1) return ((byte[])v)[0];
        }
        return -1;
    }

    private static JSONObject lens(CameraCharacteristics c) throws JSONException {
        Rect rect = c.get(CameraCharacteristics.SENSOR_INFO_PRE_CORRECTION_ACTIVE_ARRAY_SIZE);
        Size[] sizes = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
                .getOutputSizes(ImageFormat.YUV_420_888);
        if (!new Rect(0,0,1280,1280).equals(rect) || !Arrays.asList(sizes).contains(new Size(1280,1280))
                || !Integer.valueOf(CameraCharacteristics.LENS_POSE_REFERENCE_GYROSCOPE)
                        .equals(c.get(CameraCharacteristics.LENS_POSE_REFERENCE))) {
            throw new IllegalStateException("Unsupported factory geometry");
        }
        return new JSONObject().put("width",rect.width()).put("height",rect.height())
            .put("intrinsics",new JSONArray(c.get(CameraCharacteristics.LENS_INTRINSIC_CALIBRATION)))
            .put("rotation",new JSONArray(c.get(CameraCharacteristics.LENS_POSE_ROTATION)))
            .put("translation",new JSONArray(c.get(CameraCharacteristics.LENS_POSE_TRANSLATION)));
    }

    private void open(String id, int eye) throws CameraAccessException {
        ImageReader reader = readers[eye] = ImageReader.newInstance(1280,1280,ImageFormat.YUV_420_888,4);
        reader.setOnImageAvailableListener(r -> sample(r, eye), handler);
        manager.openCamera(id, new CameraDevice.StateCallback() {
            public void onDisconnected(CameraDevice c) { c.close(); fail(R.string.unavailable); }
            public void onError(CameraDevice c, int code) {
                Log.w(TAG, "Camera error " + code);
                onDisconnected(c);
            }
            public void onOpened(CameraDevice c) {
                if (closed) { c.close(); return; }
                cameras[eye] = c;
                try { configure(c,reader.getSurface()); }
                catch (Exception e) { fail(R.string.unavailable); }
            }
        }, handler);
    }

    private void configure(CameraDevice device, Surface target) throws CameraAccessException {
        CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
        request.addTarget(target);
        device.createCaptureSession(Collections.singletonList(target), new CameraCaptureSession.StateCallback() {
            public void onConfigured(CameraCaptureSession s) {
                if (closed) return;
                try { s.setRepeatingRequest(request.build(),null,handler); }
                catch (Exception e) { fail(R.string.unavailable); }
            }
            public void onConfigureFailed(CameraCaptureSession s) { fail(R.string.unavailable); }
        },handler);
    }

    private static String jpeg(Image image) {
        int w = image.getWidth()/2, h = image.getHeight()/2;
        byte[] raw = new byte[w*h*3/2];
        Image.Plane[] planes = image.getPlanes();
        for (int i=0; i<3; i++) {
            Image.Plane plane = planes[i];
            Stereo.plane(plane.getBuffer(),plane.getRowStride(),plane.getPixelStride(),i,w,h,raw);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!new YuvImage(raw,ImageFormat.NV21,w,h,null).compressToJpeg(new Rect(0,0,w,h),88,out))
            throw new IllegalStateException("JPEG failed");
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private void sample(ImageReader reader, int eye) {
        if (closed) return;
        try {
            Image image = reader.acquireLatestImage();
            if (image == null) return;
            long now = SystemClock.elapsedRealtime();
            if (busy || now < next) { image.close(); return; }
            if (frames[eye] != null) frames[eye].close();
            frames[eye] = image;
            if (frames[0] == null || frames[1] == null) return;
            long left = frames[0].getTimestamp(), right = frames[1].getTimestamp();
            if (!pairs.accept(left,right,now)) return;
            int n = ++sequence;
            busy = true;
            next = now + 380;
            handler.removeCallbacks(timeout);
            handler.postDelayed(timeout, 10000);
            JSONObject packet = new JSONObject().put("source_id","quest").put("profile","auto")
                .put("session_id",session).put("sequence",n).put("camera2",calibration)
                .put("captured_ms",left/1e6).put("timestamps",new JSONObject().put("right",right/1e6))
                .put("rgb",jpeg(frames[0])).put("right",jpeg(frames[1]));
            if (observationCapable && deviceId != null) {
                packet.put("device_id", deviceId).put("transport_epoch", session);
            }
            releaseFrames();
            uploader.execute(() -> send(packet,n,now));
        } catch (Exception e) {
            Log.w(TAG, "Frame unavailable", e);
            fail(R.string.unavailable);
        }
    }

    private void send(JSONObject packet, int n, long start) {
        try {
            if (closed) return;
            connection = Relay.vision();
            String key = viewKey;
            if (key != null) connection.setRequestProperty("X-Vision-View", key);
            if (closed) return;
            VisionResult result = VisionResult.fetch(connection,packet,session,n);
            observationCapable = result.observationCapable;
            long elapsed = SystemClock.elapsedRealtime() - start;
            if (!closed && elapsed < 1800) screen.render(this,result,n,elapsed);
        } catch (VisionResult.HttpError e) {
            if (e.code == 422 && packet.has("device_id")) {
                // A server rollback can reject the optional metadata. Resume legacy
                // sampling with the next frame and renegotiate on a valid response.
                observationCapable = false;
            } else if (!closed) screen.error(this,screen.getString(R.string.http,e.code));
        } catch (Exception e) {
            if (!closed) {
                Log.w(TAG,"Upload failed " + e.getClass().getSimpleName());
                fail(R.string.network);
            }
        } finally {
            if (connection != null) connection.disconnect();
            connection = null;
            busy = false;
        }
    }

    private void fail(int msg) {
        if (!closed) screen.error(this,screen.getString(msg));
    }

    private void releaseFrames() {
        for (int i=0; i<2; i++) {
            if (frames[i] != null) frames[i].close();
            frames[i] = null;
        }
    }

    void close() {
        closed = true;
        handler.post(() -> {
            handler.removeCallbacks(timeout);
            releaseFrames();
            for (CameraDevice camera : cameras) if (camera != null) camera.close();
            for (ImageReader reader : readers) if (reader != null) reader.close();
            uploader.shutdownNow();
            HttpsURLConnection active = connection;
            if (active != null) active.disconnect();
            thread.quitSafely();
        });
    }
}
