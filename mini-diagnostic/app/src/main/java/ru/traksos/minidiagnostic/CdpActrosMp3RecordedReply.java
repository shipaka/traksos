package ru.traksos.minidiagnostic;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;

// Interprets an already captured CDP+ ASCII reply only. No transport or request builder.
public final class CdpActrosMp3RecordedReply {
    private static final int MAX_PAIR_LENGTH = 640;

    private CdpActrosMp3RecordedReply() {}

    // Only the two-line offline import, not an Autocom log or transport stream.
    // Read one extra byte beyond the maximum so truncation never looks valid.
    public static String readInput(InputStream input) throws IOException {
        String text = readAscii(input);
        return text != null && parse(text) != null ? text : null;
    }

    static String readAscii(InputStream input) throws IOException {
        return readAscii(input, MAX_PAIR_LENGTH);
    }

    static String readAscii(InputStream input, int limit) throws IOException {
        if (limit < 1 || limit > 16384) return null;
        final byte[] bytes = new byte[limit + 4];
        int size = 0;
        while (size < bytes.length) {
            final int count = input.read(bytes,size,bytes.length-size);
            if (count < 0) break;
            if (count == 0) return null;
            size += count;
        }
        final int offset = size >= 3 && (bytes[0]&255)==0xEF
            && (bytes[1]&255)==0xBB && (bytes[2]&255)==0xBF ? 3 : 0;
        if (size-offset > limit) return null;
        for (int i=offset;i<size;i++) {
            final int c = bytes[i]&255;
            if (!isInputCharacter(c)) return null;
        }
        final String text = new String(bytes,offset,size-offset,StandardCharsets.US_ASCII);
        return text;
    }

    public static final class Result {
        public final String block;
        public final List<String> codes;

        private Result(String block, List<String> codes) {
            this.block = block;
            this.codes = Collections.unmodifiableList(new ArrayList<>(codes));
        }
    }

    // Two rows from the same USB export. Frame numbers enforce ordering;
    // they are not proof that the operator copied the matching receive frame.
    public static Result parse(String input) {
        final RecordedPair pair = parsePair(input);
        if (pair == null) return null;
        final Profile profile = Profile.find(pair.request);
        return profile == null ? null : parseReply(profile, pair.reply);
    }

    static final class RecordedPair {
        final String request;
        final String reply;
        RecordedPair(String request, String reply) {
            this.request = request;
            this.reply = reply;
        }
    }

    static RecordedPair parsePair(String input) {
        if (input == null || input.length() > MAX_PAIR_LENGTH) return null;
        // Apply the same ASCII boundary to pastes and files before trim can erase controls.
        for (int i = 0; i < input.length(); i++) {
            if (!isInputCharacter(input.charAt(i))) return null;
        }
        final String[] lines = input.trim().split("\\r?\\n", -1);
        if (lines.length != 2) return null;
        final String[] tx = lines[0].trim().split("[ \\t]+");
        final String[] rx = lines[1].trim().split("[ \\t]+", 3);
        if (tx.length != 3 || rx.length != 3 || !"TX".equals(tx[0]) || !"RX".equals(rx[0])) return null;
        if (!tx[1].matches("[1-9][0-9]{0,8}") || !rx[1].matches("[1-9][0-9]{0,8}") ||
            Integer.parseInt(rx[1]) <= Integer.parseInt(tx[1])) return null;
        return new RecordedPair(tx[2].toUpperCase(java.util.Locale.ROOT), rx[2]);
    }

    // These profiles belong to the recorded MP3 import only. Match the entire TX
    // envelope and check that RX matches its layout. RX may not echo the target;
    // this cannot prove the operator copied the corresponding response.
    enum Profile {
        MR("MR (A8)", a1("114", "A8"), 4, 4, 5, 8),
        BS("БС (A4)", a1("114", "A4"), 4, 0, 1),
        GS("GS (89)", a1("114", "89"), 4, 0),
        FR("FR (02)", a1("115", "02"), 5, 0, 2),
        INS("INS (15)", "*608_84_15_F2_18_02_FF_FF", 3, 0),
        SUSPENSION("Подвеска (91)", "*608_80_91_F2_04_18_02_FF_FF", 3, 2, 6),
        FM("FM (3D)", "*608_84_3D_F2_18_02_FF_FF", 3, 2, 3),
        GM("GM (BA)", "*608_84_BA_F2_18_02_FF_FF", 3, 2, 3, 5),
        EAPU("EAPU (40)", "*608_80_40_F2_04_18_02_FF_FF", 3, 1);

        final String block;
        final String request;
        final int width;
        final int[] observedCounts;

        Profile(String block, String request, int width, int... observedCounts) {
            this.block = block;
            this.request = request;
            this.width = width;
            this.observedCounts = observedCounts;
        }

        static String a1(String family, String target) {
            return "*609_" + family + "_3_87_" + target + "_F2_A1_FF_FF_FF_FF_FF_FF";
        }

        static Profile find(String request) {
            for (Profile profile : values()) if (profile.request.equals(request)) return profile;
            return null;
        }

        boolean observed(int count) {
            for (int observed : observedCounts) if (count == observed) return true;
            return false;
        }
    }

    static Result parseReply(Profile profile, String input) {
        return parseReply(profile, input, false);
    }

    // Only for the selected request in a verified addressed session. The standalone
    // two-line importer lacks session context and keeps the original sample checks.
    static Result parseAddressed(Profile profile, String input) {
        if (input == null || input.length() >= LIST_BYTES) return null;
        return parseReply(profile, input, true);
    }

    // "*88 255" + 255 records of three decimal bytes (" 255") + CR.
    static final int LIST_BYTES = 8 + 255 * 12;

    private static Result parseReply(Profile profile, String input, boolean addressed) {
        final String[] words = input.trim().split("[ \\t]+");
        if (words.length < 2) return null;
        final boolean countedHex = profile.width == 3;
        final int count;
        if (countedHex) {
            // *88 is a reply family, not a byte count. Its next byte explicitly counts DTC records.
            if (!"*88".equals(words[0])) return null;
            count = decimal(words[1], 255);
        } else {
            // The first token represents the total size, including itself and the positive reply tag.
            if (words.length > 255 || !"225".equals(words[1]) || (words.length - 2) % profile.width != 0
                    || !("*" + words.length).equals(words[0])) return null;
            count = (words.length - 2) / profile.width;
        }
        if (count < 0 || words.length != 2 + count * profile.width) return null;
        // Variable non-empty lists only where a complete record has been captured.
        // GS and INS have only empty examples. Never infer a new empty layout.
        boolean variable = addressed && count > 0 &&
            (profile == Profile.MR || profile == Profile.BS || profile == Profile.FR || profile == Profile.GM);
        if (!variable && !profile.observed(count)) return null;

        final List<String> codes = new ArrayList<>();
        final HashSet<String> seen = new HashSet<>();
        for (int i = 2; i < words.length; i += profile.width) {
            final int high = decimal(words[i], countedHex ? 255 : 99);
            final int low = decimal(words[i + 1], countedHex ? 255 : 99);
            if (high < 0 || low < 0) return null;
            // Remaining bytes are present, but not translated into status or other metadata.
            for (int extra = 2; extra < profile.width; extra++) {
                if (decimal(words[i + extra], 255) < 0) return null;
            }
            final String dtc = countedHex ? hexByte(high) + hexByte(low) : pad(high) + pad(low);
            if ("0000".equals(dtc) || !seen.add(dtc)) return null;
            codes.add(dtc);
        }
        return new Result(profile.block, codes);
    }

    private static String hexByte(int n) {
        final String digits = "0123456789ABCDEF";
        return "" + digits.charAt(n >> 4) + digits.charAt(n & 15);
    }

    private static boolean isInputCharacter(int c) {
        return c == '\t' || c == '\r' || c == '\n' || (c >= 32 && c <= 126);
    }

    static int decimal(String s, int maximum) {
        if (s.length() < 1 || s.length() > 3) return -1;
        int n = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return -1;
            n = n * 10 + c - '0';
        }
        return n <= maximum ? n : -1;
    }

    private static String pad(int n) { return n < 10 ? "0" + n : String.valueOf(n); }
}
