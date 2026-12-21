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

    final Bitmap preview;
    final double center;
    final String diagnostics;

    static VisionResult fetch(HttpsURLConnection conn, JSONObject packet, String id, int sequence)
            throws IOException, JSONException {
        byte[] body = packet.toString().getBytes(UTF_8);
        conn.setFixedLengthStreamingMode(body.length);
        try (OutputStream out = conn.getOutputStream()) { out.write(body); }
        int code = conn.getResponseCode();
        if (code != 200) throw new HttpError(code);
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (InputStream in = conn.getInputStream()) {
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) != -1;) {
                if (data.size() + n > 12582912) throw new IOException("Oversized result");
                data.write(buf,0,n);
            }
        }
        JSONObject json = new JSONObject(data.toString("UTF-8"));
        if (!id.equals(json.getString("session_id")) || sequence != json.getInt("sequence")
                || !"quest".equals(json.getString("source_id")) || !"upload".equals(json.getString("origin")))
            throw new IOException("Unexpected result");
        double skewMs = Math.abs(packet.getDouble("captured_ms") - packet.getJSONObject("timestamps").getDouble("right"));
        return new VisionResult(json,skewMs);
    }

    private VisionResult(JSONObject json, double skewMs) throws JSONException, IOException {
        String url = json.getJSONObject("images").getString("rgb");
        if (!url.startsWith("data:image/jpeg;base64,")) throw new IOException("Invalid preview");
        byte[] bytes = Base64.decode(url.substring(url.indexOf(',')+1), Base64.DEFAULT);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inMutable = true;
        preview = BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
        if (preview == null || preview.getWidth()!=640 || preview.getHeight()!=640)
            throw new IOException("Preview size");
        boolean metric = "stereo".equals(json.getString("depth_kind"));
        JSONObject d = json.getJSONObject("diagnostics");
        center = metric ? d.optDouble("center_distance_m") : Double.NaN;
        JSONArray objects = json.getJSONArray("objects");
        diagnostics = "depth=" + json.getString("depth_kind") + " matches=" + d.opt("stereo_matches")
            + " skew_ms=" + String.format(Locale.ROOT,"%.6f",skewMs)
            + " reason=" + Stereo.depthReason(metric,center,skewMs,d.optDouble("stereo_vertical_px"))
            + " vertical=" + d.opt("stereo_vertical_px") + " center=" + center + " objects=" + objects.length();
        Canvas canvas = new Canvas(preview);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStrokeWidth(3);
        paint.setTextSize(21);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        for (int i=Math.min(6,objects.length())-1; i>=0; i--) {
            JSONObject obj = objects.getJSONObject(i);
            JSONArray box = obj.getJSONArray("bbox");
            int x = box.getInt(0), y = box.getInt(1);
            double distance = obj.optDouble("distance_m");
            String label = obj.getString("label") + " " + Math.round(100*obj.getDouble("score")) + "%";
            if (metric && distance > 0) label += String.format(Locale.getDefault()," · %.2f m",distance);
            paint.setStyle(Paint.Style.STROKE);
            paint.setColor(0xff4ff5d7);
            canvas.drawRect(x,y,box.getInt(2),box.getInt(3),paint);
            paint.setStyle(Paint.Style.FILL);
            float width = paint.measureText(label)+14;
            float left = Math.max(0,Math.min(x,640-width));
            int top = Math.max(y-31,0);
            paint.setColor(0xe009192d);
            canvas.drawRect(left,top,left+width,top+31,paint);
            paint.setColor(Color.WHITE);
            canvas.drawText(label,left+7,top+23,paint);
        }
        paint.setColor(Color.WHITE);
        canvas.drawCircle(320,320,4,paint);
    }
}
