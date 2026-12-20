package ru.traksos.minidiagnostic;

import java.io.*;
import java.util.*;
import java.security.MessageDigest;

public final class PhoneCatalogIndex {
    private final List<String[]> rows = new ArrayList<>();
    private PhoneCatalogIndex() {}
    public static PhoneCatalogIndex load(InputStream in) throws Exception {
        byte[] bytes = new byte[209548];
        new DataInputStream(in).readFully(bytes);
        if (in.read()!=-1) throw new IOException("Unexpected size");
        StringBuilder hex=new StringBuilder();
        for(byte b: MessageDigest.getInstance("SHA-256").digest(bytes))
            hex.append(String.format(Locale.ROOT,"%02x",b & 255));
        if(!hex.toString().equals("24a4c56cc93e3f9435865860af3a57c06e806e707ebe1a338f4557190d9b8f5f"))
            throw new IOException("Unsupported catalog");
        PhoneCatalogIndex index=new PhoneCatalogIndex();
        BufferedReader reader = new BufferedReader(new InputStreamReader(new ByteArrayInputStream(bytes),"UTF-8"));
        reader.readLine();
        String line;
        while((line=reader.readLine())!=null) index.rows.add(line.split(";",-1));
        return index;
    }
    private static String speed(String[] r) {
        String[] parts = r[4].split("_", 4);
        if (parts.length == 4 && ("6*".equals(parts[0]) || "68".equals(parts[0]) || "6A".equals(parts[0]))
                && "1".equals(parts[1]) && ("250".equals(parts[2]) || "500".equals(parts[2]))) return parts[2];
        return "?";
    }

    private static String family(String protocol) {
        String p = protocol.toLowerCase(Locale.ROOT);
        if (p.startsWith("8hd") || p.startsWith("9hd")) p = p.substring(3);
        if (p.startsWith("sca")) return "scania скания";
        if (p.startsWith("volvo")) return "volvo вольво";
        if (p.startsWith("mb")) return "mercedes мерседес";
        if (p.startsWith("ren")) return "renault рено";
        if (p.startsWith("man")) return "man ман";
        return "";
    }

    private static boolean matches(String[] r, String word) {
        if (word.equals("250") || word.equals("500") || word.equals("?")) return word.equals(speed(r));
        if (word.startsWith("proto=")) return word.length()>6 && word.substring(6).equalsIgnoreCase(r[2]);
        if (word.startsWith("mid=")) {
            String mid=word.substring(4);
            if (!"HD".equals(r[8]) || mid.length()!=3) return false;
            for (int i=0;i<3;i++) if (mid.charAt(i)<'0' || mid.charAt(i)>'9') return false;
            String name=r[2].toLowerCase(Locale.ROOT);
            int pos=name.indexOf("mid"+mid);
            return pos>=0 && (pos+6==name.length() || !Character.isDigit(name.charAt(pos+6)));
        }
        if (word.startsWith("sim=")) return word.substring(4).equals(r[3]);
        if (word.startsWith("id=")) return word.substring(3).equalsIgnoreCase(r[1]);
        if (word.startsWith("sec=")) return word.substring(4).equals(r[0]);
        if (word.length() == 2 && Character.digit(word.charAt(0),16) >= 0 && Character.digit(word.charAt(1),16) >= 0) return r[1].equalsIgnoreCase(word);
        if (word.length() == 3 && Character.isDigit(word.charAt(0)) && Character.isDigit(word.charAt(1)) && Character.isDigit(word.charAt(2)))
            return word.equals(r[0]) || word.equalsIgnoreCase(r[1]);
        return r[1].equalsIgnoreCase(word) || r[2].toLowerCase(Locale.ROOT).contains(word)
            || (!word.isEmpty() && Arrays.asList(family(r[2]).split(" ")).contains(word));
    }

    public List<String> find(String query, boolean trucks) { return search(rows, query, trucks); }

    static List<String> search(List<String[]> rows, String query, boolean trucks) {
        String[] words = query.trim().toLowerCase(Locale.ROOT).split("\\s+");
        if (words.length > 0 && words[0].startsWith("calc=")) return OemReferenceMath.lookup(words);
        String oem = null;
        for (String word : words) if (word.startsWith("oem=")) {
            if (oem != null || word.length() == 4) return Collections.singletonList("Укажите один расчёт, например oem=level");
            oem = word.substring(4);
        }
        HdSignalBindings binding = HdSignalBindings.prepare(words);
        if (binding.getError() != null) return Collections.singletonList(binding.getError());
        Map<List<String>, List<String[]>> groups = new LinkedHashMap<>();
        Map<String, Set<List<String>>> alternatives = new HashMap<>();
        // A visible match is not a unique profile. Keep hidden candidates for common fields.
        List<String> exact = new ArrayList<>();
        boolean hasId=false;
        for (String w : words) {
            if (w.startsWith("id=")) hasId=true;
            if (w.startsWith("id=") || w.startsWith("sec=") || w.startsWith("sim=") || w.startsWith("proto="))
                exact.add(w);
        }
        Set<List<String>> candidates = new LinkedHashSet<>();
        outer: for (String[] r : rows) {
            if (r.length < 9 || (trucks && !"HD".equals(r[8]))) continue;
            // Keep every unrecognized ID intact. Only HD rows have been studied for reuse.
            List<String> key = Arrays.asList(r[1], r[2], r[3], r[4], r[8], "HD".equals(r[8]) ? "" : r[7]);
            Set<List<String>> profiles = alternatives.get(r[1]);
            if (profiles == null) {
                profiles = new HashSet<>();
                alternatives.put(r[1], profiles);
            }
            profiles.add(key);
            if (trucks && hasId) {
                boolean hit=true;
                for (String term : exact) if (!matches(r,term)) { hit=false; break; }
                if (hit) candidates.add(key);
            }
            if (!binding.accepts(r[2], "HD".equals(r[8]))) continue;
            if (oem != null && (!"HD".equals(r[8]) || !OemSampleMath.references(r[2]).contains(oem))) continue;
            for (String w : words) if (!w.startsWith("oem=") && !HdSignalBindings.special(w) && !matches(r, w)) continue outer;
            List<String[]> found = groups.get(key);
            if (found == null) {
                found = new ArrayList<>();
                groups.put(key, found);
            }
            found.add(r);
        }
        List<String> result = new ArrayList<>();
        for (List<String[]> found : groups.values()) {
            String[] r = found.get(0);
            StringBuilder title = new StringBuilder(r[1]).append(" · ").append(r[2])
                .append("\nВариант ").append(r[3]);
            String rate = speed(r);
            title.append(" · ").append("?".equals(rate) ? "скорость неизвестна" : rate + " кбит/с по каталогу");
            for (String[] item : found)
                title.append("\nРаздел ").append(item[0]).append(" · № ").append(item[7]);
            int count = alternatives.get(r[1]).size();
            if (count > 1) title.append("\nПрофилей с этим ID до поиска · ").append(count)
                .append(". Нужна идентификация ЭБУ.");
            if (r[1].length() > 8) title.append("\nСоставной ID каталога. Не использовать как CAN ID.");
            if (!r[5].isEmpty()) title.append("\nСовпадает с ID Actros ").append(r[5]).append(". Назначение может отличаться.");
            if (!r[6].isEmpty()) title.append("\nТот же профиль в разделах ").append(r[6]);
            if ("HD".equals(r[8])) title.append(binding.describe(r[2]));
            if (r[2].startsWith("8hdmb_ngt_") || r[2].startsWith("9hdmb_ngt_"))
                title.append("\nСправка по клапану насоса · calc=ngt");
            if ("HD".equals(r[8])) for (String key : OemSampleMath.references(r[2]))
                title.append("\nПо названию системы · calc=").append(key).append(" · поиск oem=").append(key);
            if (result.isEmpty()) title.append("\nСправочные расчёты Autocom · calc=help");
            result.add(title.toString());
        }
        if (!result.isEmpty() && !candidates.isEmpty()) {
            StringBuilder summary=new StringBuilder("По точным полям HD · ").append(candidates.size())
                .append(" · показано ").append(result.size());
            if (candidates.size()>1) {
                Set<String> protocols=new LinkedHashSet<>();
                for (List<String> candidate : candidates) protocols.add(candidate.get(1));
                String common=binding.commonFields(protocols);
                summary.append("\nНесколько вариантов. Уточните sec=, sim= или proto=.");
                if (common.isEmpty()) summary.append("\nОбщие параметры не установлены.");
                else summary.append("\nОбщие справочные параметры до фильтрации\n").append(common);
                summary.append("\nНиже — сведения отдельных профилей.");
            } else summary.append("\nСовпадение в каталоге не подтверждает связь с ЭБУ.");
            result.set(0,summary+"\n\n"+result.get(0));
        }
        return result;
    }
}
