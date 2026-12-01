package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class LegacyTrailerReferenceExportTest {
    @Test fun existingFamiliesAndUncertaintyArePreserved() {
        val rows=LegacyTrailerReferenceExport.rows()
        assertEquals(21,rows.map{it.family}.distinct().size)
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertEquals(HaldexEarlyReference.count,rows.count{it.family=="trailer:HALDEX_GEN1_2005"})
        assertEquals(KnorrTebs4Reference.count,rows.count{it.family=="trailer:KNORR_TEBS4"})
        assertEquals(VieDisplayReference.count,rows.count{it.family=="trailer:VIE_101"})
        assertTrue(rows.any{it.family=="trailer:WABCO_E_OEM_EXACT" && it.code=="002/05" && it.format=="display_reference"})
        assertTrue(rows.any{it.family=="trailer:WABCO_E_OEM_EXACT" && it.code=="001/07" && it.format=="display_reference_partial"})
        assertFalse(rows.any{it.family=="trailer:WABCO_D"})
        assertEquals(KnorrG2Td2077Reference.count,rows.count{it.family=="trailer:KNORR_G2_TD2077"})
        assertTrue(rows.filter{it.family=="trailer:KNORR_G2_TD2077"}.all{it.format=="display_reference_partial"})
        assertTrue(rows.filter{it.family=="trailer:HALDEX_TPMS2"}.all{it.format=="display_reference_partial"})
        assertTrue(rows.any{it.family=="trailer:WABCO_ELEX" && it.code=="4017-03"})
        assertTrue(rows.any{it.family=="trailer:WABCO_ELEX" && it.code=="6427503"})
        assertTrue(rows.all{it.source.startsWith("https://") && it.scope.isNotBlank() && it.description.isNotBlank()})
        assertArrayEquals(TechBaseSnapshotJson.encode(rows),TechBaseSnapshotJson.encode(rows.reversed()))
    }
}
