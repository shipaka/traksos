package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ShacmanWorkshopStage18Test {
    @Test fun exactRecordsAndDeferredDescriptions(){
        val family=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val rows=ShacmanWorkshopStage18.entries
        assertEquals(56,rows.size)
        assertEquals(56,rows.distinctBy{it.code}.size)
        assertTrue(TruckBulletinCatalog.entries.count{it.family==family}>=245)
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
        assertNull(TruckBulletinCatalog.lookup(family,"C0F5E00 SPN 24143 FMI 0"))
    }
    @Test fun pedalAndTrailerControlAreDifferent(){
        val family=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val pedal=MiniFullRepairCatalog.bulletin(family,"P163D00 SPN 15638 FMI 0")!!
        assertTrue(pedal.checks.any{it.contains("обоих каналов")})
        val trailer=MiniFullRepairCatalog.bulletin(family,"C075E00 SPN 24135 FMI 0")!!
        assertTrue(trailer.checks.any{it.contains("контрольным манометром")})
        assertTrue(trailer.checks.any{it.contains("на тягаче")})
        val wear=MiniFullRepairCatalog.bulletin(family,"P163800 SPN 14358 FMI 0")!!
        assertTrue(wear.checks.any{it.contains("состояние колодок")})
    }
}
