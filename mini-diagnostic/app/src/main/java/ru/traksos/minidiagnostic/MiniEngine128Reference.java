package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Historical display data only; never returns a profile ID or adapter instruction. */
final class MiniEngine128Reference {
    enum Scope { VOLVO_FH, RENAULT_PREMIUM_DXI }
    enum Clue {
        SCR("SCR / AdBlue"), EGR("EGR"), DXI7("DXi 7"), DXI11("DXi 11");
        final String label;
        Clue(String label) { this.label = label; }
    }
    static final class Entry {
        final Clue clue;
        final String label;
        private Entry(Clue clue, String label) {
            this.clue = clue;
            this.label = label;
        }
    }

    private static final List<Entry> VOLVO = Arrays.asList(
        new Entry(Clue.SCR, "D13A · SCR (AdBlue)"),
        new Entry(Clue.EGR, "D13B · EGR"),
        new Entry(Clue.SCR, "D13C · SCR (AdBlue)")
    );
    private static final List<Entry> RENAULT = Arrays.asList(
        new Entry(Clue.DXI7, "DXi 7 · 7 л"),
        new Entry(Clue.DXI11, "DXi 11 · управление круизом на руле"),
        new Entry(Clue.DXI11, "DXi 11 · управление круизом на панели приборов")
    );

    private static String key(String value) {
        return value.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    static Scope scope(String make, String model) {
        String maker = key(make), family = key(model);
        if (maker.equals("volvo") && (family.equals("fh") || family.equals("volvo fh"))) return Scope.VOLVO_FH;
        if ((maker.equals("renault") || maker.equals("renault trucks"))
                && family.equals("premium dxi")) return Scope.RENAULT_PREMIUM_DXI;
        return null;
    }

    static List<Clue> clues(Scope scope, boolean confirmed2009) {
        if (scope == null || !confirmed2009) return Collections.emptyList();
        return Collections.unmodifiableList(scope == Scope.VOLVO_FH
            ? Arrays.asList(Clue.SCR, Clue.EGR) : Arrays.asList(Clue.DXI7, Clue.DXI11));
    }

    static List<Entry> entries(Scope scope, boolean confirmed2009, Clue clue) {
        if (scope == null || !confirmed2009) return Collections.emptyList();
        List<Entry> result = new ArrayList<>();
        for (Entry entry : scope == Scope.VOLVO_FH ? VOLVO : RENAULT) {
            if (clue == null || clue == entry.clue) result.add(entry);
        }
        return Collections.unmodifiableList(result);
    }

    private MiniEngine128Reference() { }
}
