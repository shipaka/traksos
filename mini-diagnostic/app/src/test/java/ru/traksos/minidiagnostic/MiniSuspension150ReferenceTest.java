package ru.traksos.minidiagnostic;
import org.junit.Test;
import static org.junit.Assert.*;
import static ru.traksos.minidiagnostic.MiniEngine128Reference.Scope.*;
import static ru.traksos.minidiagnostic.MiniSuspension150Reference.Layout.*;

public class MiniSuspension150ReferenceTest {
    @Test public void gatesExactScopeAndYear() {
        assertNull(MiniEngine128Reference.scope("Renault Trucks", "Kerax"));
        assertTrue(MiniSuspension150Reference.entries(null, true, null, null, null).isEmpty());
        assertTrue(MiniSuspension150Reference.entries(VOLVO_FH, false, null, null, null).isEmpty());
    }
    @Test public void volvoHasTenFullAndEighteenRearVariants() {
        var all = MiniSuspension150Reference.entries(VOLVO_FH, true, null, null, null);
        assertEquals(28, all.size());
        assertEquals(28, all.stream().map(x -> x.layout+" "+x.axles+" "+x.detail).distinct().count());
        assertEquals(10, MiniSuspension150Reference.entries(VOLVO_FH, true, null, FULL, null).size());
        assertEquals(18, MiniSuspension150Reference.entries(VOLVO_FH, true, null, REAR, null).size());
    }
    @Test public void renaultHasTwoFullAndFiveRearVariants() {
        assertEquals(7, MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, null, null, null).size());
        assertEquals(2, MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, null, FULL, null).size());
        assertEquals(5, MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, null, REAR, null).size());
    }
    @Test public void renaultFourByTwoRearStaysAmbiguousUntilSensorCount() {
        var ambiguous = MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, "4×2", REAR, null);
        assertEquals(2, ambiguous.size());
        assertEquals(Integer.valueOf(1), ambiguous.get(0).sensors);
        assertEquals(Integer.valueOf(2), ambiguous.get(1).sensors);
        assertEquals(1, MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, "4×2", REAR, 2).size());
    }
    @Test public void volvoSixByTwoKeepsDocumentedPositions() {
        var list = MiniSuspension150Reference.entries(VOLVO_FH, true, "6×2", FULL, null);
        assertEquals(6, list.size());
        assertTrue(list.stream().anyMatch(x -> x.detail.contains("перед ведущей")));
        assertTrue(list.stream().anyMatch(x -> x.detail.contains("за ведущей")));
    }
    @Test public void incompatibleFiltersNeverFallBackToAnotherVariant() {
        assertTrue(MiniSuspension150Reference.entries(VOLVO_FH, true, "4×2", REAR, 1).isEmpty());
        assertTrue(MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, "4×2", FULL, 1).isEmpty());
        assertTrue(MiniSuspension150Reference.entries(RENAULT_PREMIUM_DXI, true, "8×2", null, null).isEmpty());
    }
}
