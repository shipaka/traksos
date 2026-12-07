package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLinkedReferenceIndexTest {
    @Test fun everyExportedRowIsReachableWithoutLosingScope() {
        val rows = TechBaseReferenceSnapshot.rows()
        val index = MiniLinkedReferenceIndex(rows)
        assertEquals(rows.size, index.count)
        assertTrue(rows.isNotEmpty())
        rows.groupBy { it.code }.forEach { (code, expected) ->
            assertEquals(expected, index.candidates(code))
        }
        assertEquals(rows.size, rows.map { Triple(it.family, it.format, it.code) }.toSet().size)
    }
    @Test fun identicalCodesRemainSeparateAndNoFuzzyLookup() {
        val index = MiniLinkedReferenceIndex.bundled
        val rows = index.candidates("00068").filter { it.family.startsWith("auxiliary:") }
        assertEquals(2, rows.size)
        assertNotEquals(rows[0].family, rows[1].family)
        assertNotEquals(rows[0].description, rows[1].description)
        assertTrue(index.candidates("invalid\ncode").isEmpty())
        assertTrue(index.candidates("x".repeat(65)).isEmpty())
        assertEquals("SPN 100 FMI 4", MiniLinkedReferenceIndex.initialCode("SPN 100 / FMI 4"))
        assertEquals("SPN 100 / FMI 32", MiniLinkedReferenceIndex.initialCode("SPN 100 / FMI 32"))
        assertEquals("00068", MiniLinkedReferenceIndex.initialCode("00068"))
    }
    @Test fun partialRecordsNeverBecomeRepairKeys() {
        TechBaseReferenceSnapshot.rows().forEach { row ->
            val key = MiniLinkedReferenceIndex.repairKey(row)
            if (row.format in MiniRepairKey.partial || row.family == "bulletin:MAN_FFR_DISPLAY_TYPE") {
                assertNull(key)
            } else {
                assertEquals(MiniRepairKey(row.family, row.format, row.code), key)
            }
        }
    }
}
