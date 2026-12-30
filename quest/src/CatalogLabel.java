package pl.venom.xr;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Optional catalogue caption; classifier labels remain the fallback. */
final class CatalogLabel {
    private CatalogLabel() {}

    static String confirmedName(Object status, Object id, Object name, Object revision) {
        if (!"confirmed".equals(status) || !(id instanceof String)
                || !((String) id).matches("[A-Za-z0-9_-]{1,128}")
                || !(name instanceof String) || ((String) name).matches("[\\s\\p{Zs}\\u2028\\u2029\\uFEFF]*")
                || ((String) name).length() > 200 || !(revision instanceof Number)) return null;
        double value = ((Number) revision).doubleValue();
        if (value < 1 || value > 9007199254740991d || value != Math.floor(value)) return null;
        return (String) name;
    }

    static String semanticName(Object translated, String raw) {
        if (!(translated instanceof String) || ((String) translated).trim().isEmpty()
                || ((String) translated).length() > 200) return raw;
        return (String) translated;
    }

    static String sha256(byte[] bytes) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder result = new StringBuilder(64);
            for (byte value : digest) {
                result.append(Character.forDigit((value & 0xff) >>> 4, 16));
                result.append(Character.forDigit(value & 0xf, 16));
            }
            return result.toString();
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
