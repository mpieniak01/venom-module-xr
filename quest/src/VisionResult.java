package pl.venom.xr;

import android.graphics.*;
import android.util.Base64;
import org.json.*;
import java.io.*;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import static java.nio.charset.StandardCharsets.UTF_8;

final class VisionResult {
    static final class HttpError extends IOException {
        final int code;
        HttpError(int code) { this.code = code; }
    }

    static final class ProtocolError extends IOException {
        ProtocolError(String message) { super(message); }
    }

    final Bitmap preview;
    final double center;
    final String diagnostics;
    final boolean observationCapable;
    final QuestSession.Profile requestedProfile;

    static VisionResult fetch(HttpsURLConnection conn, JSONObject packet, QuestSession session, int sequence)
            throws IOException, JSONException {
        byte[] body = packet.toString().getBytes(UTF_8);
        if (body.length > session.bodyLimit()) throw new ProtocolError("Quest packet exceeds negotiated limit");
        if (!session.ready()) throw new ProtocolError("Quest session closed");
        conn.setFixedLengthStreamingMode(body.length);
        try (OutputStream out = conn.getOutputStream()) { out.write(body); }
        int code = conn.getResponseCode();
        if (code != 200) throw new HttpError(code);
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (InputStream in = conn.getInputStream()) {
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) != -1;) {
                if (data.size() + n > 12582912) throw new ProtocolError("Oversized result");
                data.write(buf,0,n);
            }
        }
        JSONObject json = new JSONObject(data.toString("UTF-8"));
        if (!session.id.equals(json.getString("session_id")) || sequence != json.getInt("sequence")
                || !"quest".equals(json.getString("source_id")) || !"upload".equals(json.getString("origin"))
                || !session.scope.wire.equals(json.getString("quest_scope"))
                || !session.profile.wire.equals(json.getString("quest_profile"))
                || Double.compare(packet.getDouble("captured_ms"), json.getDouble("captured_ms")) != 0)
            throw new ProtocolError("Unexpected result");
        double skewMs = session.profile.stereo
            ? Math.abs(packet.getDouble("captured_ms") - packet.getJSONObject("timestamps").getDouble("right"))
            : Double.NaN;
        return new VisionResult(json,packet,session,skewMs);
    }

    private static boolean matchesFrame(JSONObject json, JSONObject packet, byte[] previewBytes, int size) {
        JSONObject ref = json.optJSONObject("frame_ref");
        String device = packet.optString("device_id", "");
        String transport = packet.optString("transport_epoch", "");
        return ref != null && !device.isEmpty() && !transport.isEmpty()
            && device.equals(ref.opt("device_id")) && transport.equals(ref.opt("transport_epoch"))
            && "quest".equals(ref.opt("source_id")) && packet.opt("session_id").equals(ref.opt("session_id"))
            && sameNumber(ref.opt("sequence"), packet.opt("sequence"))
            && sameNumber(ref.opt("captured_ms"), packet.opt("captured_ms"))
            && ref.opt("epoch") instanceof String && ref.optString("epoch").matches("[A-Za-z0-9_-]{1,64}")
            && "rgb".equals(ref.opt("modality")) && sameNumber(ref.opt("width"), size) && sameNumber(ref.opt("height"), size)
            && CatalogLabel.sha256(previewBytes).equals(ref.opt("sha256"));
    }

    private static boolean sameNumber(Object first, Object second) {
        return first instanceof Number && second instanceof Number
            && Double.compare(((Number) first).doubleValue(), ((Number) second).doubleValue()) == 0;
    }

    private VisionResult(JSONObject json, JSONObject packet, QuestSession session, double skewMs)
            throws JSONException, IOException {
        int size = session.profile.size;
        requestedProfile = session.requestedOperatorProfile(json.optString("quest_requested_profile"));
        String url = json.getJSONObject("images").getString("rgb");
        if (!url.startsWith("data:image/jpeg;base64,")) throw new ProtocolError("Invalid preview");
        byte[] bytes;
        try {
            bytes = Base64.decode(url.substring(url.indexOf(',')+1), Base64.DEFAULT);
        } catch (IllegalArgumentException ex) {
            throw new ProtocolError("Invalid preview encoding");
        }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
        if (options.outWidth != size || options.outHeight != size)
            throw new ProtocolError("Preview size");
        options.inJustDecodeBounds = false;
        options.inMutable = true;
        preview = BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
        if (preview == null || preview.getWidth()!=size || preview.getHeight()!=size)
            throw new ProtocolError("Preview size");
        observationCapable = session.scope == QuestSession.Scope.OPERATOR
            && Integer.valueOf(1).equals(json.opt("observation_capability"));
        boolean matchingFrame = observationCapable && matchesFrame(json, packet, bytes, size);
        boolean metric = session.profile.stereo && skewMs <= 5.0 && "stereo".equals(json.getString("depth_kind"));
        JSONObject d = json.getJSONObject("diagnostics");
        center = metric ? d.optDouble("center_distance_m") : Double.NaN;
        JSONArray objects = json.getJSONArray("objects");
        diagnostics = "depth=" + (metric ? "stereo" : "rgb") + " matches=" + d.optInt("stereo_matches",0)
            + " skew_ms=" + (session.profile.stereo ? String.format(Locale.ROOT,"%.6f",skewMs) : "n/a")
            + " reason=" + (session.profile.stereo ? Stereo.depthReason(metric,center,skewMs,d.optDouble("stereo_vertical_px")) : "rgb_only")
            + " vertical=" + d.optDouble("stereo_vertical_px") + " center=" + center + " objects=" + objects.length();
        Canvas canvas = new Canvas(preview);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        float scale = size / 640f;
        paint.setStrokeWidth(3 * scale);
        paint.setTextSize(21 * scale);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        for (int i=Math.min(6,objects.length())-1; i>=0; i--) {
            JSONObject obj = objects.getJSONObject(i);
            JSONArray box = obj.getJSONArray("bbox");
            int x = box.getInt(0), y = box.getInt(1);
            double distance = obj.optDouble("distance_m");
            String label = matchingFrame ? CatalogLabel.confirmedName(obj.opt("association_status"),
                obj.opt("catalog_object_id"), obj.opt("object_display_name"), obj.opt("catalog_revision")) : null;
            if (label == null) {
                String language = Locale.getDefault().getLanguage();
                if (!"pl".equals(language) && !"de".equals(language)) language = "en";
                JSONObject translations = obj.optJSONObject("category_labels");
                Object translated = translations == null ? null : translations.opt(language);
                label = CatalogLabel.semanticName(translated, obj.getString("label"))
                    + " " + Math.round(100*obj.getDouble("score")) + "%";
            }
            if (metric && distance > 0) label += String.format(Locale.getDefault()," · %.2f m",distance);
            paint.setStyle(Paint.Style.STROKE);
            paint.setColor(0xff4ff5d7);
            canvas.drawRect(x,y,box.getInt(2),box.getInt(3),paint);
            paint.setStyle(Paint.Style.FILL);
            if (paint.measureText(label) > size - 14 * scale) {
                int end = paint.breakText(label, true, size - 14 * scale - paint.measureText("…"), null);
                if (end > 0 && Character.isHighSurrogate(label.charAt(end - 1))) end--;
                label = label.substring(0, end) + "…";
            }
            float width = paint.measureText(label)+14 * scale;
            float left = Math.max(0,Math.min(x,size-width));
            float top = Math.max(y-31 * scale,0);
            paint.setColor(0xe009192d);
            canvas.drawRect(left,top,left+width,top+31 * scale,paint);
            paint.setColor(Color.WHITE);
            canvas.drawText(label,left+7 * scale,top+23 * scale,paint);
        }
        paint.setColor(Color.WHITE);
        canvas.drawCircle(size/2f,size/2f,4 * scale,paint);
    }
}
