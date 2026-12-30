package pl.venom.xr;

import java.nio.ByteBuffer;
import java.util.Arrays;

public final class StereoTest {
    private static void check(boolean passed) {
        if (!passed) throw new AssertionError();
    }

    public static void main(String[] args) {
        check(!Stereo.synchronizedPair(0,0));
        check(!Stereo.synchronizedPair(100,0));
        check(Stereo.synchronizedPair(123456,123456));
        check(Stereo.synchronizedPair(1,15000001));
        check(!Stereo.synchronizedPair(15000002,1));
        check(!Stereo.synchronizedPair(1,15000002));

        Stereo.PairSelector pairs = new Stereo.PairSelector();
        check(pairs.accept(1,5_000_001,0));
        check(!pairs.accept(1,15_000_002,1));
        check(!pairs.accept(1,5_000_002,200));
        check(!pairs.accept(15_000_001,1,349));
        check(!pairs.accept(15_000_002,1,350));
        check(pairs.accept(15_000_001,1,351));
        check(!pairs.accept(1,9_000_000,352));
        check(pairs.accept(5_000_001,1,360));
        check(!pairs.accept(1,9_000_000,510));
        check(pairs.accept(1,9_000_000,660));
        check(Stereo.depthReason(true,1,5,1.5).equals("ok"));
        check(Stereo.depthReason(true,Double.NaN,5,1.5).equals("center_sparse"));
        check(Stereo.depthReason(false,0,5.000001,1.5).equals("skew"));
        check(Stereo.depthReason(false,0,5,Double.NaN).equals("insufficient_matches"));
        check(Stereo.depthReason(false,0,5,1.501).equals("vertical_error"));
        check(Stereo.depthReason(false,0,5,1.5).equals("unavailable"));

        // Original 8x4 luma, 4x2 chroma. Non-zero offsets and padded rows.
        byte[] raw = new byte[12];
        ByteBuffer y = ByteBuffer.allocate(42);
        for (int i=0; i<42; i++) y.put(i,(byte)i);
        y.position(2);
        Stereo.plane(y,10,1,0,4,2,raw);
        check(y.position() == 2);
        ByteBuffer uv = ByteBuffer.wrap(new byte[]{1,2,3,4,5,6,7,8,0,0,9,10,11,12,13,14,15,16});
        Stereo.plane(uv,10,2,1,4,2,raw);
        uv.position(1);
        Stereo.plane(uv,10,2,2,4,2,raw);
        check(Arrays.equals(raw,new byte[]{2,4,6,8,22,24,26,28,2,1,6,5}));

        ByteBuffer planar = ByteBuffer.wrap(new byte[]{10,11,12,13,0,20,21,22,23});
        Stereo.plane(planar,5,1,1,4,2,raw);
        check(Arrays.equals(raw,new byte[]{2,4,6,8,22,24,26,28,2,10,6,12}));
        byte[] full = new byte[24];
        ByteBuffer fullY = ByteBuffer.allocate(24);
        for (int i=0; i<24; i++) fullY.put(i,(byte)i);
        fullY.position(1);
        Stereo.plane(fullY,6,1,0,4,4,1,full);
        ByteBuffer fullUv = ByteBuffer.wrap(new byte[]{1,2,3,4,0,5,6,7,8});
        Stereo.plane(fullUv,5,2,1,4,4,1,full);
        fullUv.position(1);
        Stereo.plane(fullUv,5,2,2,4,4,1,full);
        check(Arrays.equals(full,new byte[]{1,2,3,4,7,8,9,10,13,14,15,16,19,20,21,22,
            2,1,4,3,6,5,8,7}));
        System.out.println("Stereo time and planar/interleaved chroma checks passed");
    }
}
