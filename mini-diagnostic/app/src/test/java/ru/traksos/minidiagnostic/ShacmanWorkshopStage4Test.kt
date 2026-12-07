package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage4Test {
    @Test fun exactRecordsAndRepairBridge(){
        val rows=ShacmanWorkshopStage4.entries
        assertEquals(110,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertEquals("extended_dtc_spn_fmi",export.format)
            assertNotNull(MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(r.code,card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun gasLeakDoesNotSuggestElectricalTestingOrDieselRepair(){
        val gas=BulletinFamily.WEICHAI_OH6_NBR_REFERENCE
        val leak=MiniFullRepairCatalog.bulletin(gas,"P0094 SPN 1240 FMI 10")!!
        assertTrue(leak.checks.any{it.contains("прекратить эксплуатацию")})
        assertFalse(leak.checks.any{it.contains("прозвон")})
        val pressure=MiniFullRepairCatalog.bulletin(gas,"P0087 SPN 2980 FMI 1")!!
        assertTrue(pressure.checks.any{it.contains("газовым ТС")})
        assertFalse(pressure.checks.any{it.contains("фильтры, подсос воздуха")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.WEICHAI_EDC17,"P0087 SPN 2980 FMI 1"))
    }
    @Test fun bodyReferencesStayCandidates(){
        val keys=MiniModelWorkshopIndex.brandCandidates("Shacman")
        assertTrue(keys.contains("bulletin:SHACMAN_EVM_NBR_REFERENCE"))
        assertTrue(keys.contains("bulletin:SHACMAN_PEPS_NBR_REFERENCE"))
        assertTrue(keys.contains("bulletin:WEICHAI_OH6_NBR_REFERENCE"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Shacman","X6000").contains("bulletin:SHACMAN_EVM_NBR_REFERENCE"))
    }
}
