package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;

// Interprets an already captured CDP+ ASCII reply only. No transport or request builder.
public final class CdpActrosMp3RecordedReply {
    private CdpActrosMp3RecordedReply() {}

    public static final class Result {
        public final String block;
        public final List<String> codes;

        private Result(String block, List<String> codes) {
            this.block = block;
            this.codes = Collections.unmodifiableList(new ArrayList<>(codes));
        }
    }

    // One row: explicit target from the capture, followed by its one matched ASCII reply.
    // Unknown variants are withheld, not treated as an empty fault list.
    public static Result parse(String input) {
        if (input == null || input.length() > 512 || input.indexOf('\n') >= 0 || input.indexOf('\r') >= 0) return null;
        final String[] words = input.trim().split("[ \\t]+");
        if (words.length < 3) return null;
        final String block;
        final int count;
        if ("A8".equalsIgnoreCase(words[0])) {
            block = "MR (A8)";
            count = 34;
        } else if ("A4".equalsIgnoreCase(words[0])) {
            block = "БС (A4)";
            count = 6;
        } else return null;
        if (words.length != count + 1 || !("*" + count).equals(words[1]) || !"225".equals(words[2])) return null;
        final List<String> codes = new ArrayList<>();
        final HashSet<String> seen = new HashSet<>();
        for (int i = 3; i < words.length; i += 4) {
            final int high = decimal(words[i], 99);
            final int low = decimal(words[i + 1], 99);
            // The two remaining bytes are present but their semantics are not established.
            if (high < 0 || low < 0 || decimal(words[i + 2], 255) < 0 || decimal(words[i + 3], 255) < 0) return null;
            final String dtc = pad(high) + pad(low);
            if ("0000".equals(dtc) || !seen.add(dtc)) return null;
            codes.add(dtc);
        }
        return new Result(block, codes);
    }

    private static int decimal(String s, int maximum) {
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
