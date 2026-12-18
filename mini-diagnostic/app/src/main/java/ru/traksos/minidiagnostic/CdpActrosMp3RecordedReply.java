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
        final byte[] bytes = new byte[MAX_PAIR_LENGTH + 4];
        int size = 0;
        while (size < bytes.length) {
            final int count = input.read(bytes,size,bytes.length-size);
            if (count < 0) break;
            if (count == 0) return null;
            size += count;
        }
        final int offset = size >= 3 && (bytes[0]&255)==0xEF
            && (bytes[1]&255)==0xBB && (bytes[2]&255)==0xBF ? 3 : 0;
        if (size-offset > MAX_PAIR_LENGTH) return null;
        for (int i=offset;i<size;i++) {
            final int c = bytes[i]&255;
            if (c != '\t' && c != '\r' && c != '\n' && (c < 32 || c > 126)) return null;
        }
        final String text = new String(bytes,offset,size-offset,StandardCharsets.US_ASCII);
        return parse(text) != null ? text : null;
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
        if (input == null || input.length() > MAX_PAIR_LENGTH) return null;
        // Apply the same ASCII boundary to pasted text as to imported files.
        for (int i = 0; i < input.length(); i++) {
            final char ch = input.charAt(i);
            if (ch != '\t' && ch != '\r' && ch != '\n' && (ch < 32 || ch > 126)) return null;
        }
        final String[] lines = input.trim().split("\\r?\\n", -1);
        if (lines.length != 2) return null;
        final String[] tx = lines[0].trim().split("[ \\t]+");
        final String[] rx = lines[1].trim().split("[ \\t]+", 3);
        if (tx.length != 3 || rx.length != 3 || !"TX".equals(tx[0]) || !"RX".equals(rx[0])) return null;
        if (!tx[1].matches("[1-9][0-9]{0,8}") || !rx[1].matches("[1-9][0-9]{0,8}") ||
            Integer.parseInt(rx[1]) <= Integer.parseInt(tx[1])) return null;
        final CdpAddressedKwpRequest request = CdpAddressedKwpRequest.parse(tx[2]);
        if (request == null || !"*609_114_3".equals(request.family) || request.format != 0x87 ||
            request.tester != 0xF2 || request.service() != 0xA1 || !request.hasSingleIdentifier(1)) return null;
        if (request.target != 0xA8 && request.target != 0xA4) return null;
        return parseReply(request.target == 0xA8 ? "A8" : "A4", rx[2]);
    }

    private static Result parseReply(String address, String input) {
        final String[] words = (address + " " + input.trim()).split("[ \\t]+");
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
