package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage17Test {
    @Test fun exactRecordsAndSafety(){
        val family=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val rows=ShacmanWorkshopStage17.entries
        assertEquals(60,rows.size)
        assertEquals(60,rows.distinctBy{it.code}.size)
        assertEquals(189,TruckBulletinCatalog.entries.count{it.family==family})
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
        val valve=MiniFullRepairCatalog.bulletin(family,"P1E2000 SPN 8222 FMI 0")!!
        assertTrue(valve.checks.any{it.contains("впускной или выпускной")})
        val sas=MiniFullRepairCatalog.bulletin(family,"U143200 SPN 13012 FMI 0")!!
        assertTrue(sas.checks.any{it.contains("точный датчик ESP/SAS")})
        assertNull(TruckBulletinCatalog.lookup(family,"U143200 SPN 13012 FMI 4"))
    }
}
