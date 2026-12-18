package ru.traksos.minidiagnostic;

import org.junit.Test;
import java.util.Arrays;
import static org.junit.Assert.*;

public class MiniEbs136ReferenceTest {
    @Test public void onlyExactModelFamiliesMatch() {
        assertEquals(MiniEbs136Reference.Scope.VOLVO_FH, MiniEbs136Reference.scope(" Volvo ", "FH"));
        assertEquals(MiniEbs136Reference.Scope.RENAULT_PREMIUM_DXI,
            MiniEbs136Reference.scope("Renault Trucks", "Premium   DXi"));
        assertNull(MiniEbs136Reference.scope("Volvo", "FH4"));
        assertNull(MiniEbs136Reference.scope("Renault", "Kerax"));
        assertNull(MiniEbs136Reference.scope("Renault", "Premium"));
        assertNull(MiniEbs136Reference.scope("Renault", "FH"));
        assertNull(MiniEbs136Reference.scope("Volvo", "Premium DXi"));
    }

    @Test public void noCandidatesWithoutModelYearConfirmation() {
        assertTrue(MiniEbs136Reference.variants(MiniEbs136Reference.Scope.VOLVO_FH, false, null).isEmpty());
        assertTrue(MiniEbs136Reference.variants(null, true, null).isEmpty());
        assertTrue(MiniEbs136Reference.axleOptions(MiniEbs136Reference.Scope.RENAULT_PREMIUM_DXI, false).isEmpty());
    }

    @Test public void historicalRowsRetainEveryDistinctConfiguration() {
        assertEquals(13, MiniEbs136Reference.variants(MiniEbs136Reference.Scope.VOLVO_FH, true, null).size());
        assertEquals(6, MiniEbs136Reference.variants(MiniEbs136Reference.Scope.RENAULT_PREMIUM_DXI, true, null).size());
        assertEquals(Arrays.asList("4×2", "6×2", "6×4", "8×2", "8×4"),
            MiniEbs136Reference.axleOptions(MiniEbs136Reference.Scope.VOLVO_FH, true));
    }

    @Test public void volvoSixByTwoKeepsBothPositions() {
        var variants = MiniEbs136Reference.variants(MiniEbs136Reference.Scope.VOLVO_FH, true, "6×2");
        assertEquals(2, variants.size());
        assertTrue(variants.stream().anyMatch(x -> x.label.contains("перед ведущей")));
        assertTrue(variants.stream().anyMatch(x -> x.label.contains("за ведущей")));
    }

    @Test public void renaultFourByTwoKeepsBothTractorTypesAndRigid() {
        var variants = MiniEbs136Reference.variants(MiniEbs136Reference.Scope.RENAULT_PREMIUM_DXI, true, "4×2");
        assertEquals(3, variants.size());
        assertEquals(2, variants.stream().filter(x -> x.label.contains("тягач")).count());
        assertTrue(variants.stream().anyMatch(x -> x.label.contains("Basic+")));
        assertTrue(variants.stream().anyMatch(x -> x.label.contains("Full")));
        assertTrue(MiniEbs136Reference.variants(MiniEbs136Reference.Scope.RENAULT_PREMIUM_DXI, true, "8×4").isEmpty());
    }
}
