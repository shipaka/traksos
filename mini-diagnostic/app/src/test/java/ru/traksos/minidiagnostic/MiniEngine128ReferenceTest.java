package ru.traksos.minidiagnostic;

import org.junit.Test;
import java.util.Arrays;
import static org.junit.Assert.*;
import static ru.traksos.minidiagnostic.MiniEngine128Reference.Clue.*;
import static ru.traksos.minidiagnostic.MiniEngine128Reference.Scope.*;

public class MiniEngine128ReferenceTest {
    @Test public void restrictsToExactModels() {
        assertEquals(VOLVO_FH, MiniEngine128Reference.scope("Volvo", "FH"));
        assertEquals(RENAULT_PREMIUM_DXI, MiniEngine128Reference.scope(" Renault Trucks ", "Premium   DXi"));
        assertNull(MiniEngine128Reference.scope("Volvo", "FH4"));
        assertNull(MiniEngine128Reference.scope("Renault Trucks", "Kerax"));
        assertNull(MiniEngine128Reference.scope("Renault Trucks", "Premium"));
        assertNull(MiniEngine128Reference.scope("Volvo", "Premium DXi"));
    }
    @Test public void requiresExplicitModelYear() {
        assertTrue(MiniEngine128Reference.entries(VOLVO_FH, false, SCR).isEmpty());
        assertTrue(MiniEngine128Reference.clues(RENAULT_PREMIUM_DXI, false).isEmpty());
        assertTrue(MiniEngine128Reference.entries(null, true, null).isEmpty());
    }
    @Test public void preservesThreeRowsWhenTheClueIsUnknown() {
        assertEquals(3, MiniEngine128Reference.entries(VOLVO_FH, true, null).size());
        assertEquals(3, MiniEngine128Reference.entries(RENAULT_PREMIUM_DXI, true, null).size());
    }
    @Test public void scrDoesNotChooseBetweenD13AAndD13C() {
        var list = MiniEngine128Reference.entries(VOLVO_FH, true, SCR);
        assertEquals(2, list.size());
        assertTrue(list.get(0).label.startsWith("D13A"));
        assertTrue(list.get(1).label.startsWith("D13C"));
        assertEquals(Arrays.asList(SCR, EGR), MiniEngine128Reference.clues(VOLVO_FH, true));
    }
    @Test public void dxi11KeepsTheTwoDocumentedCruiseLayouts() {
        var list = MiniEngine128Reference.entries(RENAULT_PREMIUM_DXI, true, DXI11);
        assertEquals(2, list.size());
        assertTrue(list.get(0).label.contains("на руле"));
        assertTrue(list.get(1).label.contains("на панели"));
        assertEquals(1, MiniEngine128Reference.entries(RENAULT_PREMIUM_DXI, true, DXI7).size());
    }
    @Test public void filtersDoNotCrossBetweenManufacturers() {
        assertTrue(MiniEngine128Reference.entries(VOLVO_FH, true, DXI11).isEmpty());
        assertTrue(MiniEngine128Reference.entries(RENAULT_PREMIUM_DXI, true, SCR).isEmpty());
    }
}
