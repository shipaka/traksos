package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import static ru.traksos.minidiagnostic.MiniEngine128Reference.Scope.*;

final class MiniSuspension150Reference {
    enum Layout {
        FULL("Полная пневмоподвеска"), REAR("Задняя пневмоподвеска");
        final String label;
        Layout(String label) { this.label = label; }
    }
    static final class Entry {
        final String axles;
        final Layout layout;
        final Integer sensors;
        final String detail;
        private Entry(String axles, Layout layout, Integer sensors, String detail) {
            this.axles = axles;
            this.layout = layout;
            this.sensors = sensors;
            this.detail = detail;
        }
    }
    private static Entry v(String axles, Layout layout, String detail) {
        return new Entry(axles, layout, null, detail);
    }
    private static Entry r(String axles, Layout layout, int sensors) {
        return new Entry(axles, layout, sensors, sensors == 1 ? "1 датчик" : "2 датчика");
    }
    private static final String FRONT = "дополнительная ось перед ведущей";
    private static final String REAR_RIGID = "дополнительная ось за ведущей, одиночное шасси";
    private static final String REAR_TRACTOR = "дополнительная ось за ведущей, тягач";
    private static final String IND = "помета ind";
    private static final List<Entry> VOLVO = Arrays.asList(
        v("4×2", Layout.FULL, ""), v("6×2", Layout.FULL, FRONT), v("6×2", Layout.FULL, REAR_RIGID),
        v("6×2", Layout.FULL, REAR_TRACTOR), v("6×4", Layout.FULL, ""),
        v("4×2", Layout.FULL, IND), v("6×2", Layout.FULL, FRONT+", "+IND),
        v("6×2", Layout.FULL, REAR_RIGID+", "+IND), v("6×2", Layout.FULL, REAR_TRACTOR+", "+IND),
        v("6×4", Layout.FULL, IND),
        v("4×2", Layout.REAR, "одиночное шасси"), v("4×2", Layout.REAR, "тягач"),
        v("6×2", Layout.REAR, FRONT), v("6×2", Layout.REAR, REAR_RIGID),
        v("6×2", Layout.REAR, REAR_TRACTOR), v("6×4", Layout.REAR, ""), v("8×2", Layout.REAR, ""),
        v("8×4", Layout.REAR, ""), v("8×4", Layout.REAR, "тридем"),
        v("4×2", Layout.REAR, "одиночное шасси, "+IND), v("4×2", Layout.REAR, "тягач, "+IND),
        v("6×2", Layout.REAR, FRONT+", "+IND), v("6×2", Layout.REAR, REAR_RIGID+", "+IND),
        v("6×2", Layout.REAR, REAR_TRACTOR+", "+IND), v("6×4", Layout.REAR, IND),
        v("8×2", Layout.REAR, IND), v("8×4", Layout.REAR, IND), v("8×4", Layout.REAR, "тридем, "+IND)
    );
    private static final List<Entry> RENAULT = Arrays.asList(
        r("4×2", Layout.REAR, 1), r("4×2", Layout.REAR, 2), r("6×2", Layout.REAR, 2),
        r("6×4", Layout.REAR, 2), r("8×4", Layout.REAR, 2), r("4×2", Layout.FULL, 2), r("6×2", Layout.FULL, 2)
    );

    static List<Entry> entries(MiniEngine128Reference.Scope scope, boolean confirmed2009,
                               String axles, Layout layout, Integer sensors) {
        if (scope == null || !confirmed2009 || (scope != RENAULT_PREMIUM_DXI && sensors != null)) {
            return Collections.emptyList();
        }
        List<Entry> matches = new ArrayList<>();
        for (Entry entry : scope == VOLVO_FH ? VOLVO : RENAULT) {
            if ((axles == null || axles.equals(entry.axles))
                    && (layout == null || layout == entry.layout)
                    && (sensors == null || sensors.equals(entry.sensors))) matches.add(entry);
        }
        return Collections.unmodifiableList(matches);
    }

    static List<String> axleOptions(MiniEngine128Reference.Scope scope, boolean confirmed2009) {
        Set<String> result = new LinkedHashSet<>();
        for (Entry entry : entries(scope, confirmed2009, null, null, null)) result.add(entry.axles);
        List<String> sorted = new ArrayList<>(result);
        Collections.sort(sorted);
        return Collections.unmodifiableList(sorted);
    }

    private MiniSuspension150Reference() { }
}
