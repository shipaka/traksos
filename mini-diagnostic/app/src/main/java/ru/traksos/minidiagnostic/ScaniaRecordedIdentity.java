package ru.traksos.minidiagnostic;

import java.nio.charset.StandardCharsets;

/** Display-only fingerprints. Length and offsets exclude the two response bytes.
 * Never display untrusted text, VINs or serials. Never select a route from a label. */
final class ScaniaRecordedIdentity {
    private ScaniaRecordedIdentity() {}

    static String label(String address, String reply, String fallback) {
        int index = ScaniaS6.addresses().indexOf(address);
        if (reply == null || !ScaniaS6.match(index, reply)) return fallback;
        byte[] raw = ScaniaS6.payload(reply, "*90 128 ");
        String s = new String(raw, StandardCharsets.ISO_8859_1);
        switch (address) {
            case "00":
                if (s.length() == 360 && s.startsWith("DC1224 ",129) && s.startsWith("HPI ",179))
                    return fallback + " · DC1224 HPI";
                break;
            case "0B":
                if (s.length() == 193 && s.startsWith("BMS EBS5",169))
                    return fallback + " · Knorr-Bremse BMS EBS5";
                break;
            case "17":
                if (s.length() == 263 && s.startsWith("ICL ICL2 C",66))
                    return fallback + " · ICL2 C";
                break;
            case "2F":
                if (s.length() == 224 && s.startsWith("ECAS CAN2",121))
                    return fallback + " · WABCO ECAS CAN2";
                break;
            case "30":
                if (s.length() == 212 && s.startsWith("WABCO",18))
                    return fallback + " · WABCO";
                break;
            case "1E":
                if (s.length() == 130 && s.startsWith("CUV 1.00",91))
                    return fallback + " · Hella CUV 1.00";
                break;
            case "27":
                if (s.length() == 161 && s.startsWith("COO7x",119))
                    return fallback + " · COO7x";
                break;
            default:
                break;
        }
        return fallback;
    }
}
