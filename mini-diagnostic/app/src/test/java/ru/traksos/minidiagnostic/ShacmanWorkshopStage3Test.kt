package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage3Test {
    @Test fun exactRecordsAndRepairBridge(){
        val rows=ShacmanWorkshopStage3.entries
        assertEquals(85,rows.size)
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
    @Test fun controllerAndUnresolvedMappingsStaySeparated(){
        val wise=BulletinFamily.WEICHAI_WISE11_NBR_REFERENCE
        val bosch=BulletinFamily.WEICHAI_WISE11_BOSCH_NBR_REFERENCE
        assertNotNull(TruckBulletinCatalog.lookup(wise,"10 SPN 1136 FMI 13"))
        assertNull(TruckBulletinCatalog.lookup(wise,"10"))
        assertNull(TruckBulletinCatalog.lookup(bosch,"10 SPN 1136 FMI 13"))
        assertNull(TruckBulletinCatalog.lookup(wise,"P0115 SPN 110 FMI 17"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.SHACMAN_TPMS_NBR_REFERENCE,"B100417 SPN 521093 FMI 1"))
        val t=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_TPMS_NBR_REFERENCE,"B100433 SPN 521003 FMI 0")!!
        assertTrue(t.checks.any{it.contains("CAN-сегмент")})
    }
}
