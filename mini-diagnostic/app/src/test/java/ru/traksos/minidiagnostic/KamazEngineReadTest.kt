package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazEngineReadTest {
    @Test fun explicitCodesDeduplicatedAndBounded() {
        val result = KamazEngineReport.parse("SPN 100 FMI 1\nSPN: 110 / FMI: 3\nSPN 100 FMI 1\nSPN 524288 FMI 2\nSPN 100 FMI 32\n100 1")
        assertEquals(listOf(ImportedEngineDtc(100, 1), ImportedEngineDtc(110, 3)), result.codes)
        assertEquals(3, result.rejectedLines)
    }
    @Test fun unknownCodesPreserved() {
        val result = KamazEngineReport.parse("SPN 524287 FMI 31")
        assertEquals(listOf(ImportedEngineDtc(524287,31)),result.codes)
        assertTrue(KamazEngineReport.describe(result.codes.single()).contains("524287"))
    }
    @Test fun emptyOrOversizedDoesNotIndicateHealthyVehicle() {
        assertTrue(KamazEngineReport.parse("").codes.isEmpty())
        assertTrue(KamazEngineReport.parse("x".repeat(16385)).rejectedLines > 0)
    }
}
