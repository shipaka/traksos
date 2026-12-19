package ru.traksos.minidiagnostic;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Reference mentions only. No ECU routes or conversion factors. */
public final class ParameterReference {
    public static final int SIZE = 145841;
    private static final String VERSION = "75821862008c4a77b570569d9697bb961f94e6de0bf414a727f93a0099a9768b";
    private static final String[] SUMMARY = {
        "volvo|всего 168 · давление 61 · обороты 22 · температура 35 · скорость 17 · положение 72 · электрика 105 · датчик 47 · счётчик 3 · уровень 19 · топливо 17 · момент 2 · нагрузка 4 · износ 9",
        "mb|всего 150 · давление 43 · обороты 9 · датчик 21 · электрика 23 · положение 36 · скорость 10 · уровень 14 · температура 15 · счётчик 7 · топливо 14 · износ 1 · момент 5 · нагрузка 1",
        "man|всего 80 · электрика 8 · давление 18 · температура 9 · скорость 3 · положение 18 · топливо 4 · датчик 20 · обороты 4 · износ 1 · уровень 3 · счётчик 4 · момент 2",
        "daf|всего 60 · скорость 4 · обороты 9 · положение 24 · топливо 13 · электрика 9 · уровень 15 · давление 14 · счётчик 2 · температура 8 · датчик 8 · нагрузка 1 · пробег 2",
        "iveco|всего 54 · давление 21 · скорость 3 · положение 15 · электрика 8 · температура 7 · топливо 8 · износ 1 · датчик 11 · уровень 9 · обороты 4 · счётчик 3 · нагрузка 1",
        "scania|всего 54 · давление 19 · датчик 15 · обороты 13 · уровень 6 · положение 13 · топливо 9 · момент 4 · электрика 10 · нагрузка 4 · температура 10 · износ 1 · скорость 2 · пробег 1",
        "tr|всего 34 · электрика 34 · датчик 23 · давление 1 · нагрузка 1 · скорость 12",
        "renault|всего 30 · обороты 5 · давление 6 · положение 7 · датчик 7 · скорость 1 · уровень 3 · нагрузка 2 · пробег 3 · топливо 4 · электрика 6",
        "cummins|всего 29 · давление 1 · скорость 13 · обороты 6 · топливо 1 · положение 2 · нагрузка 2 · температура 1 · уровень 2",
        "trailer|всего 25 · давление 5 · датчик 6 · пробег 4 · скорость 3 · электрика 4 · счётчик 1",
        "generic|всего 19 · положение 3 · счётчик 1 · обороты 1 · скорость 3 · уровень 1 · датчик 3 · давление 1 · нагрузка 1 · пробег 1",
        "mitsubishi|всего 14 · обороты 11 · положение 1 · температура 1 · давление 4",
        "sca|всего 12 · топливо 3 · температура 3 · уровень 3 · нагрузка 1 · износ 2 · электрика 1 · счётчик 1 · давление 4 · датчик 3 · обороты 2 · положение 1",
        "zftraxon|всего 10 · положение 10",
        "mitsu|всего 8 · обороты 5 · положение 5 · датчик 3 · давление 3 · топливо 4 · температура 2 · уровень 2",
        "allison|всего 7 · положение 2 · обороты 1 · давление 1 · температура 1",
        "gen|всего 7 · давление 2 · топливо 2",
        "mbtruck|всего 7 · обороты 1 · положение 1",
        "ive|всего 6 · температура 4 · положение 2 · обороты 1 · давление 1 · датчик 2 · электрика 1 · уровень 1 · нагрузка 1",
        "astronic|всего 6 · положение 6 · давление 2 · уровень 1 · датчик 1",
        "nissan|всего 6 · обороты 1 · положение 1",
        "mbbus|всего 5 · давление 1 · датчик 3 · обороты 2 · момент 2 · электрика 2 · положение 3",
        "ren|всего 5 · температура 2 · топливо 2 · давление 1 · уровень 2 · датчик 1 · электрика 3 · обороты 1 · скорость 1 · положение 1",
        "knorr|всего 4 · скорость 1 · датчик 3 · электрика 1 · уровень 1",
        "volvobus|всего 4 · давление 4 · электрика 3 · уровень 3 · датчик 3",
        "zf|всего 4 · обороты 2 · давление 1 · скорость 2",
        "evobus|всего 3 · уровень 3 · датчик 3 · давление 1",
        "genbus|всего 3 · положение 2 · скорость 2 · датчик 1",
        "hino|всего 3 · обороты 3 · положение 3 · датчик 2",
        "isuzu|всего 3 · обороты 2 · температура 1 · топливо 1 · уровень 1 · положение 1",
        "astroniclite|всего 2 · положение 2",
        "generell|всего 2 · пробег 1",
        "haldex|всего 2 · скорость 2 · датчик 2 · давление 1 · положение 1",
        "manbus|всего 2 · давление 2",
        "scabus|всего 2 · температура 1 · электрика 2 · давление 1 · нагрузка 1 · датчик 1",
        "zfastronic|всего 2",
        "dafmotorturbotest|всего 1 · положение 1",
        "diwa3|всего 1 · положение 1",
        "fordcargo|всего 1",
        "ivecoeurocargo|всего 1 · электрика 1 · уровень 1 · нагрузка 1 · датчик 1",
        "ivegearboxagile|всего 1 · положение 1",
        "ladog|всего 1 · обороты 1 · температура 1 · топливо 1 · уровень 1 · положение 1",
        "ma|всего 1 · счётчик 1",
        "mileage|всего 1 · пробег 1",
        "scaniabus|всего 1 · уровень 1 · датчик 1",
        "scan|всего 1 · обороты 1 · температура 1",
        "service|всего 1",
        "vdl|всего 1 · уровень 1 · датчик 1",
        "vehicle|всего 1 · скорость 1",
        "voith|всего 1 · положение 1",
        "volare|всего 1",
        "vovlo|всего 1 · электрика 1",
        "mbhd|всего 1 · электрика 1 · положение 1"
    };

    private static String label(String key) {
        switch (key) {
            case "mb":
            case "mbtruck":
            case "mbhd":
            case "mbbus": return "Mercedes-Benz Мерседес";
            case "scania":
            case "sca":
            case "scabus":
            case "scaniabus": return "Scania Скания";
            case "volvo":
            case "volvobus": return "Volvo Вольво";
            case "iveco":
            case "ive":
            case "ivegearboxagile":
            case "ivecoeurocargo": return "Iveco Ивеко";
            case "man":
            case "manbus": return "MAN МАН";
            case "renault":
            case "ren": return "Renault Рено";
            case "daf":
            case "dafmotorturbotest": return "DAF ДАФ";
            case "trailer": return "Прицеп Trailer";
            case "mitsubishi":
            case "mitsu": return "Mitsubishi Мицубиси";
            case "zftraxon":
            case "astronic":
            case "zf":
            case "zfastronic":
            case "astroniclite": return "ZF";
            case "cummins": return "Cummins Камминз";
            default: return "Семейство";
        }
    }

    private final List<String> rows = new ArrayList<>();
    private final List<String> keys = new ArrayList<>();

    private static String normalize(String text) {
        return text.toLowerCase(Locale.ROOT).replace('ё','е').replace('_',' ').replace('-',' ');
    }

    private void add(String family, String description) {
        String row = label(family) + " · " + family + "\n" + description;
        rows.add(row);
        keys.add(normalize(row));
    }

    public static ParameterReference summary() {
        ParameterReference result = new ParameterReference();
        for (String line : SUMMARY) {
            int split = line.indexOf('|');
            result.add(line.substring(0, split), line.substring(split + 1));
        }
        return result;
    }

    public static ParameterReference load(byte[] bytes) throws Exception {
        if (bytes.length != SIZE) throw new IOException("Unexpected size");
        StringBuilder hash = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes))
            hash.append(String.format(Locale.ROOT, "%02x", b & 255));
        if (!VERSION.contentEquals(hash)) throw new IOException("Unexpected reference version");
        ParameterReference result = new ParameterReference();
        String[] lines = new String(bytes, StandardCharsets.UTF_8).split("\\r?\\n");
        if (lines.length != 850) throw new IOException("Incomplete index");
        for (int i = 1; i < lines.length; i++) result.addLine(lines[i]);
        return result;
    }

    // Only the pinned export is accepted. No semicolons or newlines inside fields.
    void addLine(String line) throws IOException {
        String[] fields = line.split(";", -1);
        if (fields.length != 6) throw new IOException("Malformed row");
        String title = fields[2];
        if (title.startsWith("\"") && title.endsWith("\"") && title.length() >= 2)
            title = title.substring(1, title.length()-1).replace("\"\"", "\"");
        String topics = fields[3].isEmpty() ? "" : "\nТемы: " + fields[3].replace(",", ", ");
        String units = fields[4].isEmpty() ? "" : "\nВ тексте: " + fields[4].replace(",", ", ");
        add(fields[1], title + topics + units + "\n" + fields[5] + " · " + fields[0]);
    }

    public List<String> search(String query) {
        String[] terms = normalize(query).trim().split("\\s+");
        List<String> matches = new ArrayList<>();
        outer: for (int i = 0; i < rows.size(); i++) {
            for (String term : terms) if (!keys.get(i).contains(term)) continue outer;
            matches.add(rows.get(i));
        }
        return matches;
    }
}
