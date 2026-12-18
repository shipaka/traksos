package ru.traksos.minidiagnostic;

/** Offline comparison of two observed 29-bit IDs. Does not manufacture a request or identify an ECU. */
public final class CdpCanAddressEvidence {
    private CdpCanAddressEvidence() {}
    public static boolean physicalShape(int id, boolean extended) {
        if (!extended || id < 0 || id > 0x1fffffff) return false;
        int prefix = id >>> 16;
        // Exact ISO-TP 18DA shape and the separate 1CDA priority variant seen in the catalog.
        if (prefix != 0x18da && prefix != 0x1cda) return false;
        return ((id >>> 8) & 0xff) != (id & 0xff);
    }
    public static boolean swappedPair(int first, boolean firstExtended, int second, boolean secondExtended) {
        return physicalShape(first, firstExtended) && physicalShape(second, secondExtended)
            && (first >>> 16) == (second >>> 16)
            && ((first >>> 8) & 0xff) == (second & 0xff)
            && (first & 0xff) == ((second >>> 8) & 0xff);
    }
}
