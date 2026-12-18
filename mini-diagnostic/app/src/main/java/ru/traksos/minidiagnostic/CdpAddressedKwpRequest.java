package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

// Recorded CDP+ KWP-shaped envelopes, NOT a command builder or a route table.
// Only the observed transport prefixes are recognized. Target is the requested
// address, not evidence that the actual reply originated at that address.
final class CdpAddressedKwpRequest {
    final String family;
    final int format;
    final int target;
    final int tester;
    final List<Integer> payload;

    private CdpAddressedKwpRequest(String family, int format, int target, int tester,
                                   List<Integer> payload) {
        this.family = family;
        this.format = format;
        this.target = target;
        this.tester = tester;
        this.payload = Collections.unmodifiableList(new ArrayList<>(payload));
    }

    static CdpAddressedKwpRequest parse(String frame) {
        if (frame == null || frame.length() < 5 || frame.length() > 1024) return null;
        final String[] words = frame.split("_", -1);
        final String family;
        final int offset;
        switch (words[0].toUpperCase(Locale.ROOT)) {
            case "*608": family = "*608"; offset = 1; break;
            case "*607": family = "*607"; offset = 1; break;
            case "*644":
            case "*64B":
                if (words.length < 2 || !"07".equals(words[1])) return null;
                family = words[0].toUpperCase(Locale.ROOT) + "_07"; offset = 2; break;
            case "*609":
                if (words.length < 3 || !"114".equals(words[1]) || !"3".equals(words[2])) return null;
                family = "*609_114_3"; offset = 3; break;
            default: return null;
        }
        if (words.length < offset + 4) return null;
        int format = hex(words[offset]), target = hex(words[offset + 1]), tester = hex(words[offset + 2]);
        if (format < 0 || target < 0 || tester < 0 || (format & 0xC0) != 0x80) return null;
        final int length = format & 0x3F;
        if (length == 0 || words.length != offset + 3 + length) return null;
        List<Integer> bytes = new ArrayList<>(length);
        for (int i = offset + 3; i < words.length; i++) {
            int value = hex(words[i]);
            if (value < 0) return null;
            bytes.add(value);
        }
        return new CdpAddressedKwpRequest(family, format, target, tester, bytes);
    }

    // Distinguish an invalid addressed 608 from an ordinary bare service line.
    static boolean hasAddressed608Prefix(String frame) {
        if (frame == null || !frame.regionMatches(true, 0, "*608_", 0, 5)) return false;
        int next = frame.indexOf('_', 5);
        if (next != 7) return false;
        int value = hex(frame.substring(5, next));
        return value >= 0x80 && value <= 0xBF;
    }

    int service() { return payload.get(0); }

    // Only observed single-index / single-DID requests with exact length or
    // FF-filled seven-byte envelope qualify. Retain all other payload bytes.
    boolean hasSingleIdentifier(int size) {
        if (payload.size() == size) return true;
        if (payload.size() != 7 || size < 1 || size > 7) return false;
        for (int i = size; i < payload.size(); i++) if (payload.get(i) != 0xFF) return false;
        return true;
    }

    private static int hex(String word) {
        if (word.length() != 2 || !word.matches("[0-9A-Fa-f]{2}")) return -1;
        return Integer.parseInt(word, 16);
    }
}
