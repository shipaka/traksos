package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class LegacyTrailerReferenceExportTest {
    @Test fun existingFamiliesAndUncertaintyArePreserved() {
        val rows=LegacyTrailerReferenceExport.rows()
        assertEquals(31,rows.map{it.family}.distinct().size)
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertEquals(HaldexEarlyReference.count,rows.count{it.family=="trailer:HALDEX_GEN1_2005"})
        assertEquals(KnorrTebs4Reference.count,rows.count{it.family=="trailer:KNORR_TEBS4"})
        assertEquals(VieDisplayReference.count,rows.count{it.family=="trailer:VIE_101"})
        assertTrue(rows.any{it.family=="trailer:WABCO_E_OEM_EXACT" && it.code=="002/05" && it.format=="display_reference_partial" && it.description.contains("Противоречие")})
        assertTrue(rows.any{it.family=="trailer:WABCO_E_OEM_EXACT" && it.code=="001/07" && it.format=="display_reference_partial"})
        val excluded=setOf(DisplayReferenceEdition.BENDIX_ADV_SINGLE,DisplayReferenceEdition.BENDIX_ADV_MC2,
            DisplayReferenceEdition.THERMO_KING_ALARMS_NA,DisplayReferenceEdition.CARRIER_ADVANCE_REV_D,
            DisplayReferenceEdition.CARRIER_APX_REV_D,DisplayReferenceEdition.WEBASTO_AT2000STC_F,
            DisplayReferenceEdition.WEBASTO_AT2000STC_HEX,DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_CAN,
            DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_LIN)
        assertEquals(DisplayReferenceEdition.entries.filterNot{it in excluded}.map{"trailer:"+it.name}.toSet(),rows.map{it.family}.toSet())
        val driver=rows.filter{it.family=="trailer:WABCO_D"}
        assertTrue(driver.all{it.format in setOf("display_component_only","display_fault_type_only")})
        assertEquals(SmartBoardReference.entries(EcuFamily.WABCO_TEBS_D).size+SmartBoardReference.exportTypes().size,driver.size)
        assertFalse(driver.any{it.code=="001/07"})
        val compact=rows.filter{it.family=="trailer:WABCO_COMPACT_TESTER"}
        assertEquals(WabcoCompactReference.fieldCount,compact.size)
        assertTrue(compact.any{it.code=="d" && it.format=="display_component_only"})
        assertFalse(compact.any{it.code.length!=1})
        assertTrue(rows.any{it.family=="trailer:WABCO_D_SYSTEM" && it.code=="05" && it.description.contains("Противоречие")})
        assertEquals(KnorrG2Td2077Reference.count,rows.count{it.family=="trailer:KNORR_G2_TD2077"})
        assertTrue(rows.filter{it.family=="trailer:KNORR_G2_TD2077"}.all{it.format=="display_reference_partial"})
        assertTrue(rows.filter{it.family=="trailer:HALDEX_TPMS2"}.all{it.format=="display_reference_partial"})
        assertTrue(rows.any{it.family=="trailer:WABCO_ELEX" && it.code=="4017-03"})
        assertTrue(rows.any{it.family=="trailer:WABCO_ELEX" && it.code=="6427503"})
        assertTrue(rows.all{it.source.startsWith("https://") && it.scope.isNotBlank() && it.description.isNotBlank()})
        assertArrayEquals(TechBaseSnapshotJson.encode(rows),TechBaseSnapshotJson.encode(rows.reversed()))
    }
}
