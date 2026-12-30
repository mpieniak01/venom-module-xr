package pl.venom.xr;

import static java.nio.charset.StandardCharsets.UTF_8;

public final class CatalogLabelTest {
    private static void equal(Object expected, Object actual) {
        if (!java.util.Objects.equals(expected, actual)) throw new AssertionError(actual);
    }

    public static void main(String[] args) {
        equal("Desk lamp", CatalogLabel.confirmedName("confirmed", "lamp_1", "Desk lamp", 4));
        for (String status : new String[]{"unknown", "proposed", "conflict", "revoked", "rejected"})
            equal(null, CatalogLabel.confirmedName(status, "lamp_1", "Desk lamp", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "../lamp", "Desk lamp", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", " ", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "\u00A0", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "\u2003", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "\uFEFF", 4));
        equal("Desk\u00A0lamp", CatalogLabel.confirmedName("confirmed", "lamp_1", "Desk\u00A0lamp", 4));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "Desk lamp", 1.25));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "Desk lamp", Double.NaN));
        equal(null, CatalogLabel.confirmedName("confirmed", "lamp_1", "Desk lamp", "4"));
        equal("Lodówka", CatalogLabel.semanticName("Lodówka", "refrigerator"));
        equal("refrigerator", CatalogLabel.semanticName(null, "refrigerator"));
        equal("refrigerator", CatalogLabel.semanticName(" ", "refrigerator"));
        equal("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            CatalogLabel.sha256("abc".getBytes(UTF_8)));
    }
}
