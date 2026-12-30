package pl.venom.xr;

import java.nio.ByteBuffer;

/** A pair spans less than half a frame at 30 Hz. No single-eye fallback. */
final class Stereo {
    static boolean synchronizedPair(long left, long right) {
        return left > 0 && right > 0 && Math.abs(left - right) <= 15000000L;
    }

    private static final long METRIC_SKEW_NS = 5_000_000L;

    /** Keep sampling fresh frames while looking for a depth-capable pair.
     * Never hold a stale candidate for upload when the window expires.
     */
    static final class PairSelector {
        private long deadlineMs = -1;

        boolean accept(long left, long right, long nowMs) {
            if (!synchronizedPair(left,right)) return false;
            if (Math.abs(left-right) > METRIC_SKEW_NS) {
                if (deadlineMs < 0) deadlineMs = nowMs + 150;
                if (nowMs < deadlineMs) return false;
            }
            deadlineMs = -1;
            return true;
        }
    }

    static String depthReason(boolean metric, double center, double skewMs, double verticalPx) {
        if (metric) return center > 0 ? "ok" : "center_sparse";
        if (skewMs > METRIC_SKEW_NS / 1e6) return "skew";
        if (!Double.isFinite(verticalPx)) return "insufficient_matches";
        return verticalPx > 1.5 ? "vertical_error" : "unavailable";
    }

    /** Decimate by two in each direction without changing field of view.
     * Android YUV_420_888 buffers may have row padding and interleaved chroma.
     * NV21 layout is Y followed by interleaved V,U.
     */
    static void plane(ByteBuffer src, int rowStride, int pixelStride, int plane,
                      int width, int height, byte[] result) {
        plane(src, rowStride, pixelStride, plane, width, height, 2, result);
    }

    static void plane(ByteBuffer src, int rowStride, int pixelStride, int plane,
                      int width, int height, int reduction, byte[] result) {
        if (reduction != 1 && reduction != 2) throw new IllegalArgumentException("Invalid reduction");
        int base = src.position();
        int step = plane == 0 ? 1 : 2;
        int offset = plane == 0 ? 0 : width * height + 2 - plane;
        for (int y = 0; y < height / step; y++) {
            int from = base + reduction * y * rowStride;
            int to = offset + y * width;
            for (int x = 0; x < width / step; x++) {
                result[to + x * step] = src.get(from + reduction * x * pixelStride);
            }
        }
    }
}
