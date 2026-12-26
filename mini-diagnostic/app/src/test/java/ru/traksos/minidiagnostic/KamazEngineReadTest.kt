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

    @Test fun oemNamesAreNotUnqualifiedKamazDiagnoses() {
        val oem = KamazEngineReport.describe(ImportedEngineDtc(1076,10))
        assertTrue(oem.contains("название из OEM-источника"))
        assertTrue(oem.contains("применимость и точная причина не подтверждены"))
        assertTrue(oem.contains("Не переносить фирменные сочетания SPN/FMI"))
        assertTrue(oem.contains("Cummins Onan"))
        assertTrue(oem.contains("SPN 1076 / FMI 10"))
        val standard = KamazEngineReport.describe(ImportedEngineDtc(100,1))
        assertFalse(standard.contains("название из OEM-источника"))
        assertTrue(standard.contains("SPN 100 / FMI 1"))
        for (fmi in listOf(2,10)) {
            val unknown = KamazEngineReport.describe(ImportedEngineDtc(3217,fmi))
            assertTrue(unknown.contains("не расшифрован"))
            assertFalse(unknown.contains("диагностика EGR"))
            assertFalse(unknown.contains("Кислородный сигнал"))
            assertNull(MiniFaultPresentation.j1939(3217,fmi).source)
        }
    }
}
