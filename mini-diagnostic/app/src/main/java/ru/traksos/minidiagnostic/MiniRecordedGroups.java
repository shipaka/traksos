package ru.traksos.minidiagnostic;

/** Offline labels only. The caller has already checked both IDs, speed and adapter ACK. */
final class MiniRecordedGroups {
    private MiniRecordedGroups() {}

    // Reuse the identity offsets of the recorded S6 session. Never retain the payload.
    static String identity(String address, String reply) {
        switch (address) {
            case "19": return ScaniaRecordedIdentity.acc(address,reply) ? "ACC · климат" : "";
            case "17": return ScaniaS6.match(2,reply) ? "ICL · приборная панель" : "";
            case "2F": return ScaniaS6.match(3,reply) ? "SMS · подвеска" : "";
            case "30": return ScaniaS6.match(4,reply) ? "APS · обработка воздуха" : "";
            case "1E": return ScaniaS6.match(5,reply) ? "VIS · система видимости" : "";
            case "27": return ScaniaS6.match(6,reply) ? "COO · координатор" : "";
            default: return "";
        }
    }

    static String probe(String priority, String reply) {
        if (!"*! 0x02".equals(reply)) return "";
        if ("18".equals(priority)) return " · профиль EMS/EMD1, SIM 1 · связь с блоком не подтверждена";
        if ("1C".equals(priority)) return " · профиль EMS/EMD1, SIM 2 · связь с блоком не подтверждена";
        return "";
    }
}
