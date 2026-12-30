package pl.venom.xr;

import android.content.pm.PackageManager;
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
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

/** One foreground analysis session. All camera operations share a serial handler. */
final class QuestCameras {
    private static final String TAG = "VenomVision";
    private final CameraManager manager;
    private final CameraDevice[] cameras = new CameraDevice[2];
    private final boolean[] awaitingClose = new boolean[2];
    private boolean closeCleanupDone;
    private final List<Runnable> closeCallbacks = new ArrayList<>();
    private boolean released;
    private final ImageReader[] readers = new ImageReader[2];
    private final Stereo.PairSelector pairs = new Stereo.PairSelector();
    private final Image[] frames = new Image[2];
    private final long[] lastFrame = new long[2];
    private final HandlerThread thread = new HandlerThread("QuestCamera");
    private final Handler handler;
    private final ExecutorService uploader = Executors.newSingleThreadExecutor();
    private final JSONObject calibration = new JSONObject();
    private final QuestSession session;
    private final VisionActivity screen;
    private final String deviceId;
    private final int eyeCount;
    private volatile boolean observationCapable, closed, busy;
    private volatile HttpsURLConnection connection;
    private boolean dispatched;
    private int sequence;
    private volatile long next;
    private long lastAccepted;

    QuestCameras(VisionActivity activity, QuestSession session) {
        this.session = session;
        eyeCount = session.profile.stereo ? 2 : 1;
        screen = activity;
        deviceId = session.scope == QuestSession.Scope.OPERATOR ? deviceIdentity(activity) : null;
        manager = screen.getSystemService(CameraManager.class);
        thread.start();
        handler = new Handler(thread.getLooper());
        uploader.execute(() -> {
            try {
                negotiate();
                if (closed) return;
                screen.ready(this, session);
                handler.post(this::initialize);
            } catch (VisionResult.HttpError e) {
                if (e.code == 404 || e.code == 405) fail(R.string.capability);
                else failHttp(e.code);
            } catch (VisionResult.ProtocolError | JSONException e) {
                fail(R.string.capability);
            } catch (SSLException e) {
                fail(QuestSession.retryableTls(e) ? R.string.network : R.string.cert);
            } catch (IOException e) {
                fail(R.string.network);
            }
        });
    }

    private boolean accessible() {
        return screen.checkSelfPermission(VisionActivity.PERMISSION) == PackageManager.PERMISSION_GRANTED
            && screen.getSystemService(PowerManager.class).isInteractive();
    }

    private void initialize() {
        if (closed) return;
        if (!accessible()) { fail(R.string.permission); return; }
        try {
            String[] ids = new String[eyeCount];
            for (String id : manager.getCameraIdList()) {
                CameraCharacteristics info = manager.getCameraCharacteristics(id);
                if (metadata(info, "camera_source") != 0) continue;
                int eye = metadata(info, "position");
                if (eye >= 0 && eye < eyeCount) {
                    if (ids[eye] != null) throw new IllegalStateException("Duplicate camera role");
                    ids[eye] = id;
                }
            }
            lastAccepted = SystemClock.elapsedRealtime();
            for (int i = 0; i < eyeCount; i++) {
                if (ids[i] == null) throw new IllegalStateException("Missing camera role");
                CameraCharacteristics info = manager.getCameraCharacteristics(ids[i]);
                if (session.profile.stereo)
                    calibration.put(i == 0 ? "left" : "right", lens(info));
                else requireSize(info);
                lastFrame[i] = lastAccepted;
                open(ids[i], i);
            }
            handler.postDelayed(watchdog, 1000);
        } catch (Exception e) {
            Log.w(TAG, "Camera initialization failed " + e.getClass().getSimpleName());
            fail(R.string.unavailable);
        }
    }

    private final Runnable watchdog = new Runnable() {
        @Override public void run() {
            if (closed) return;
            if (!accessible()) { fail(R.string.permission); return; }
            long now = SystemClock.elapsedRealtime();
            for (int i=0; i<eyeCount; i++) {
                if (now - lastFrame[i] > 10000) { fail(R.string.unavailable); return; }
            }
            if (session.retryExpired(now)) { fail(R.string.network); return; }
            if (session.profile.stereo && !busy && now >= next && now - lastAccepted > 10000) {
                fail(R.string.sync);
                return;
            }
            handler.postDelayed(this, 1000);
        }
    };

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

    private static void requireSize(CameraCharacteristics c) {
        Size[] sizes = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
                .getOutputSizes(ImageFormat.YUV_420_888);
        if (!Arrays.asList(sizes).contains(new Size(1280,1280)))
            throw new IllegalStateException("Unsupported camera size");
    }

    private static JSONObject lens(CameraCharacteristics c) throws JSONException {
        requireSize(c);
        Rect rect = c.get(CameraCharacteristics.SENSOR_INFO_PRE_CORRECTION_ACTIVE_ARRAY_SIZE);
        if (!new Rect(0,0,1280,1280).equals(rect)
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
        awaitingClose[eye] = true;
        try {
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
                public void onClosed(CameraDevice c) {
                    awaitingClose[eye] = false;
                    finishCloseIfReady();
                }
            }, handler);
        } catch (CameraAccessException | RuntimeException e) {
            awaitingClose[eye] = false;
            throw e;
        }
    }

    private void configure(CameraDevice device, Surface target) throws CameraAccessException {
        CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
        request.addTarget(target);
        device.createCaptureSession(Collections.singletonList(target), new CameraCaptureSession.StateCallback() {
            public void onConfigured(CameraCaptureSession s) {
                if (closed) { s.close(); return; }
                try { s.setRepeatingRequest(request.build(),null,handler); }
                catch (Exception e) { fail(R.string.unavailable); }
            }
            public void onConfigureFailed(CameraCaptureSession s) { s.close(); fail(R.string.unavailable); }
        },handler);
    }

    private String jpeg(Image image) {
        int w = session.profile.size, h = session.profile.size;
        int reduction = image.getWidth()/w;
        byte[] raw = new byte[w*h*3/2];
        Image.Plane[] planes = image.getPlanes();
        for (int i=0; i<3; i++) {
            Image.Plane plane = planes[i];
            Stereo.plane(plane.getBuffer(),plane.getRowStride(),plane.getPixelStride(),i,w,h,reduction,raw);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (!new YuvImage(raw,ImageFormat.NV21,w,h,null).compressToJpeg(new Rect(0,0,w,h),88,out))
            throw new IllegalStateException("JPEG failed");
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private void sample(ImageReader reader, int eye) {
        if (closed) return;
        if (!accessible()) { fail(R.string.permission); return; }
        try {
            Image image = reader.acquireLatestImage();
            if (image == null) return;
            long now = SystemClock.elapsedRealtime();
            lastFrame[eye] = now;
            if (busy || now < next) { image.close(); lastAccepted = now; return; }
            if (session.retryExpired(now)) { image.close(); fail(R.string.network); return; }
            if (!session.ready()) {
                image.close();
                releaseFrames();
                busy = true;
                uploader.execute(this::reconnect);
                return;
            }
            if (frames[eye] != null) frames[eye].close();
            frames[eye] = image;
            if (frames[0] == null || (session.profile.stereo && frames[1] == null)) return;
            long left = frames[0].getTimestamp();
            if (left <= 0) return;
            long right = session.profile.stereo ? frames[1].getTimestamp() : 0;
            if (session.profile.stereo && !pairs.accept(left,right,now)) return;
            int n = ++sequence;
            busy = true;
            lastAccepted = now;
            next = now + 380;
            JSONObject packet = new JSONObject().put("source_id","quest").put("profile","auto")
                .put("session_id",session.id).put("sequence",n)
                .put("captured_ms",left/1e6).put("rgb",jpeg(frames[0]));
            if (session.profile.stereo)
                packet.put("camera2",calibration)
                    .put("timestamps",new JSONObject().put("right",right/1e6))
                    .put("right",jpeg(frames[1]));
            if (observationCapable && deviceId != null)
                packet.put("device_id", deviceId).put("transport_epoch", session.id);
            releaseFrames();
            uploader.execute(() -> send(packet,n,now));
        } catch (Exception e) {
            if (!closed) Log.w(TAG, "Frame unavailable " + e.getClass().getSimpleName());
            fail(R.string.unavailable);
        }
    }

    private void negotiate() throws IOException, JSONException {
        if (closed) throw new IOException("Session closed");
        connection = Relay.questCapabilities();
        try {
            if (closed) throw new IOException("Session closed");
            int code = connection.getResponseCode();
            if (code != 200) throw new VisionResult.HttpError(code);
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) != -1;) {
                    if (data.size() + n > 16384) throw new VisionResult.ProtocolError("Capability size");
                    data.write(buffer,0,n);
                }
            }
            JSONObject json = new JSONObject(data.toString("UTF-8"));
            if (!(json.opt("version") instanceof Number) || !(json.opt("max_body_bytes") instanceof Number)
                || json.getDouble("version") != 1.0 || json.getDouble("max_body_bytes") != json.getInt("max_body_bytes")
                || !session.negotiate(1, strings(json.getJSONArray("scopes")),
                    strings(json.getJSONArray("profiles")), json.getInt("max_body_bytes")))
                throw new VisionResult.ProtocolError("Unsupported capability");
        } finally {
            connection.disconnect();
            connection = null;
        }
    }

    private static List<String> strings(JSONArray values) throws JSONException {
        List<String> result = new ArrayList<>();
        for (int i=0; i<values.length(); i++) {
            Object value = values.get(i);
            if (!(value instanceof String)) throw new JSONException("Invalid capability list");
            result.add((String)value);
        }
        return result;
    }

    private void reconnect() {
        try {
            negotiate();
        } catch (VisionResult.HttpError e) {
            if (transientHttp(e.code)) retry();
            else if (e.code == 404 || e.code == 405) fail(R.string.capability);
            else failHttp(e.code);
        } catch (VisionResult.ProtocolError | JSONException e) {
            fail(R.string.capability);
        } catch (SSLException e) {
            if (QuestSession.retryableTls(e)) retry();
            else fail(R.string.cert);
        } catch (IOException e) {
            retry();
        } finally {
            busy = false;
        }
    }

    private synchronized boolean dispatch() {
        if (closed || !session.ready()) return false;
        dispatched = true;
        return true;
    }

    private void send(JSONObject packet, int n, long start) {
        try {
            if (!accessible()) { fail(R.string.permission); return; }
            if (!dispatch()) return;
            connection = Relay.questVision(session);
            if (closed) return;
            VisionResult result = VisionResult.fetch(connection,packet,session,n);
            observationCapable = result.observationCapable;
            session.recovered();
            long elapsed = SystemClock.elapsedRealtime() - start;
            if (!closed) {
                // The verified control response has its own server-side lifetime.
                // An expired local preview must not suppress a requested downgrade.
                if (result.requestedProfile != null && result.requestedProfile != session.profile)
                    screen.switchProfile(this, result.requestedProfile);
                else if (elapsed < 1800) screen.render(this,result,n,elapsed);
            }
        } catch (VisionResult.HttpError e) {
            if (transientHttp(e.code)) retry();
            else if (e.code == 404 || e.code == 405) fail(R.string.capability);
            else failHttp(e.code);
        } catch (VisionResult.ProtocolError | JSONException e) {
            fail(R.string.capability);
        } catch (SSLException e) {
            if (QuestSession.retryableTls(e)) retry();
            else fail(R.string.cert);
        } catch (IOException e) {
            retry();
        } finally {
            if (connection != null) connection.disconnect();
            connection = null;
            busy = false;
        }
    }

    private static boolean transientHttp(int code) {
        return code == 408 || code == 429 || code == 500 || code == 502 || code == 503 || code == 504;
    }

    private void retry() {
        if (closed) return;
        long now = SystemClock.elapsedRealtime();
        long delay = session.retryDelay(now);
        if (delay < 0) fail(R.string.network);
        else {
            next = Math.max(next, now + delay);
            screen.retrying(this);
        }
    }

    private void failHttp(int code) {
        if (!closed) {
            close();
            screen.error(this,screen.getString(R.string.http,code));
        }
    }

    private void fail(int msg) {
        if (!closed) {
            close();
            screen.error(this,screen.getString(msg));
        }
    }

    private void releaseFrames() {
        for (int i=0; i<2; i++) {
            if (frames[i] != null) frames[i].close();
            frames[i] = null;
        }
    }

    void close() {
        close(null);
    }

    void close(Runnable afterClose) {
        boolean revoke;
        synchronized (this) {
            if (released) {
                if (afterClose != null) afterClose.run();
                return;
            }
            if (afterClose != null) closeCallbacks.add(afterClose);
            if (closed) return;
            closed = true;
            session.close();
            revoke = dispatched;
        }
        handler.post(() -> {
            handler.removeCallbacks(watchdog);
            releaseFrames();
            for (CameraDevice camera : cameras) if (camera != null) camera.close();
            for (ImageReader reader : readers) if (reader != null) reader.close();
            uploader.shutdownNow();
            HttpsURLConnection active = connection;
            if (active != null) active.disconnect();
            closeCleanupDone = true;
            finishCloseIfReady();
        });
        if (revoke) new Thread(() -> revoke(session), "QuestCameraStop").start();
    }

    private void finishCloseIfReady() {
        if (!closeCleanupDone || awaitingClose[0] || awaitingClose[1]) return;
        closeCleanupDone = false;
        List<Runnable> callbacks;
        synchronized (this) {
            released = true;
            callbacks = new ArrayList<>(closeCallbacks);
            closeCallbacks.clear();
        }
        thread.quitSafely();
        for (Runnable callback : callbacks) callback.run();
    }

    private static void revoke(QuestSession session) {
        // A tombstone also covers a delayed packet already racing the stop request.
        for (int attempt=0; attempt<2; attempt++) {
            HttpsURLConnection conn = null;
            try {
                byte[] data = new JSONObject().put("session_id", session.id)
                    .put("scope", session.scope.wire).toString().getBytes(UTF_8);
                conn = Relay.questStop(session);
                conn.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = conn.getOutputStream()) { out.write(data); }
                int status = conn.getResponseCode();
                if (status >= 200 && status < 300) return;
                if (!transientHttp(status)) break;
            } catch (IOException | JSONException e) {
                // Capture and local preview are already closed; remote freshness expires.
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        Log.w(TAG, "Quest camera stop not acknowledged");
    }
}
