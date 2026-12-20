package ru.traksos.minidiagnostic;

import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import static org.junit.Assert.*;

public class RecordedDtcListComparisonTest {
    @Test public void equalCountsDifferentRecordsAndStatus() {
        var a=RecordedDtcListComparison.parse("18","*88 2 104 30 229 108 30 37");
        var b=RecordedDtcListComparison.parse("18","*88 2 104 30 165 123 30 37");
        var d=RecordedDtcListComparison.compare(a,b);
        assertEquals(2,a.count());assertEquals(2,b.count());
        assertEquals(Collections.singletonList("681E"),d.retained);
        assertEquals(Collections.singletonList("681E"),d.changed);
        assertEquals(Collections.singletonList("6C1E"),d.absent);
        assertEquals(Collections.singletonList("7B1E"),d.added);
    }
    @Test public void a1FourByteRecordsAreDecimalIds() {
        var a=RecordedDtcListComparison.parse("114","*10 225 5 8 66 0 40 41 1 255");
        var b=RecordedDtcListComparison.parse("114","*6 225 5 8 67 0");
        var d=RecordedDtcListComparison.compare(a,b);
        assertEquals(Collections.singletonList("0508"),d.retained);
        assertEquals(Collections.singletonList("0508"),d.changed);
        assertEquals(Collections.singletonList("4041"),d.absent);
    }
    @Test public void a1FiveByteRecordsAllExtraBytesCompared() {
        var a=RecordedDtcListComparison.parse("115","*7 225 5 8 66 0 255");
        var b=RecordedDtcListComparison.parse("115","*7 225 5 8 66 0 0");
        assertEquals(Collections.singletonList("0508"),RecordedDtcListComparison.compare(a,b).changed);
    }
    @Test public void emptyExactLists() {
        assertEquals(0,RecordedDtcListComparison.parse("18","*88 0").count());
        assertEquals(0,RecordedDtcListComparison.parse("115","*2 225").count());
    }
    @Test public void duplicateInvalidAndUnknownAreRejected() {
        for(String bad:Arrays.asList("*88 2 104 30 229 104 30 1","*88 1 0 0 0","*88 0 1","*88 1 256 30 1","*88 1 104 30 -1","*!","*88  0"))
            assertNull(bad,RecordedDtcListComparison.parse("18",bad));
        assertNull(RecordedDtcListComparison.parse("114","*6 225 100 8 66 0"));
        assertNull(RecordedDtcListComparison.parse("114","*7 225 1 1 1 1"));
        assertNull(RecordedDtcListComparison.parse("unknown","*2 225"));
    }
    @Test public void differentLayoutsCannotBeCompared() {
        assertNull(RecordedDtcListComparison.compare(RecordedDtcListComparison.parse("18","*88 0"),RecordedDtcListComparison.parse("114","*2 225")));
        assertNull(RecordedDtcListComparison.compare(RecordedDtcListComparison.parse("114","*2 225"),RecordedDtcListComparison.parse("115","*2 225")));
    }
    @Test public void orderByIdentityNotRecordPosition() {
        var a=RecordedDtcListComparison.parse("18","*88 2 104 30 1 108 30 2");
        var b=RecordedDtcListComparison.parse("18","*88 2 108 30 2 104 30 1");
        var d=RecordedDtcListComparison.compare(a,b);
        assertEquals(2,d.retained.size());assertTrue(d.changed.isEmpty()&&d.absent.isEmpty()&&d.added.isEmpty());
    }
}
