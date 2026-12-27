package ru.traksos.minidiagnostic;

/** Import hints only. These strings are never used for adapter I/O or ECU selection. */
final class MiniDemoReference {
    private MiniDemoReference() {}

    // Called after matching both 18DA identifiers, SIM 1, 250 kbit/s and *256.
    static String scania(String address, int count) {
        if (count < 1) return "";
        String family;
        switch (address) {
            case "17": family = "ICL · приборная панель"; break;
            case "27": family = "COO · координатор"; break;
            case "2F": family = "SMS · подвеска"; break;
            case "30": family = "APS · обработка воздуха"; break;
            default: return "";
        }
        return " · По каталогу: " + family + " · вариантов: " + count +
                " · версия ЭБУ не определена";
    }

    // Only the literal field overlaps. Neither an adapter ACK nor a demo identifies a vehicle.
    static String legacy(String command, String reply) {
        if (!"*1".equals(reply)) return "";
        switch (command) {
            case "*66F_88":
            case "*66F_A3":
            case "*66F_E8":
                return " · Совпало только поле команды. Марка и блок не определены";
            default: return "";
        }
    }
}
