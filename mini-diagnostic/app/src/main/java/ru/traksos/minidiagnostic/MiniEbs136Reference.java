package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Brief historical handbook. Results never authorize a diagnostic profile or transport. */
final class MiniEbs136Reference {
    enum Scope { VOLVO_FH, RENAULT_PREMIUM_DXI }
    static final class Variant {
        final String axles;
        final String label;
        private Variant(String axles, String label) {
            this.axles = axles;
            this.label = label;
        }
    }

    private static Variant v(String axles, String label) { return new Variant(axles, label); }
    private static final List<Variant> VOLVO = Arrays.asList(
        v("4×2", "EBS Gen3 · 4×2"),
        v("6×2", "EBS Gen3 · 6×2, дополнительная ось перед ведущей"),
        v("6×2", "EBS Gen3 · 6×2, дополнительная ось за ведущей"),
        v("6×4", "EBS Gen3 · 6×4"),
        v("6×4", "EBS Gen3 · 6×4, двойные модуляторы, исполнение 23 т"),
        v("6×4", "EBS Gen3 · 6×4, двойные модуляторы, исполнение 26 т"),
        v("8×2", "EBS Gen3 · 8×2, дополнительная ось перед ведущей"),
        v("8×2", "EBS Gen3 · 8×2, дополнительная ось за ведущей"),
        v("8×4", "EBS Gen3 · 8×4"),
        v("8×4", "EBS Gen3 · 8×4, двойные модуляторы, исполнение 23 т"),
        v("8×4", "EBS Gen3 · 8×4, двойные модуляторы, исполнение 26 т"),
        v("8×4", "EBS Gen3 · 8×4, тридем"),
        v("8×4", "EBS Gen3 · 8×4, тридем, двойные модуляторы")
    );
    private static final List<Variant> RENAULT = Arrays.asList(
        v("4×2", "EBS Basic+ · 4×2, одиночное шасси"),
        v("4×2", "EBS Basic+ · 4×2, тягач"),
        v("4×2", "EBS Full · 4×2, тягач"),
        v("6×2", "EBS Basic+ · 6×2, одиночное шасси"),
        v("6×2", "EBS Basic+ · 6×2, тягач"),
        v("6×2", "EBS Full · 6×2, тягач")
    );

    private static String key(String value) {
        return value.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    static Scope scope(String make, String model) {
        String maker = key(make);
        String family = key(model);
        if (maker.equals("volvo") && (family.equals("fh") || family.equals("volvo fh"))) {
            return Scope.VOLVO_FH;
        }
        if ((maker.equals("renault") || maker.equals("renault trucks"))
                && family.equals("premium dxi")) {
            return Scope.RENAULT_PREMIUM_DXI;
        }
        return null;
    }

    static List<Variant> variants(Scope scope, boolean confirmedModelYear2009, String axles) {
        if (scope == null || !confirmedModelYear2009) return Collections.emptyList();
        List<Variant> rows = scope == Scope.VOLVO_FH ? VOLVO : RENAULT;
        List<Variant> matches = new ArrayList<>();
        for (Variant row : rows) {
            if (axles == null || row.axles.equals(axles)) matches.add(row);
        }
        return Collections.unmodifiableList(matches);
    }

    static List<String> axleOptions(Scope scope, boolean confirmedModelYear2009) {
        Set<String> result = new LinkedHashSet<>();
        for (Variant row : variants(scope, confirmedModelYear2009, null)) result.add(row.axles);
        return Collections.unmodifiableList(new ArrayList<>(result));
    }

    private MiniEbs136Reference() { }
}
