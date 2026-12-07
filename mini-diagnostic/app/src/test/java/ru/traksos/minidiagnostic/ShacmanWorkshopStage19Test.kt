package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ShacmanWorkshopStage19Test {
    @Test fun exactMixedGroupAndResearchScope(){
        val family=BulletinFamily.SHACMAN_MISC_NBR_REFERENCE
        val rows=ShacmanWorkshopStage19.entries
        assertEquals(54,rows.size)
        assertEquals(54,rows.distinctBy{it.code}.size)
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertEquals(TruckSystem.UNKNOWN,MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.any{it.contains("фактический контроллер")})
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
        val fuse=MiniFullRepairCatalog.bulletin(family,"B110628 SPN 521317 FMI 20")!!
        assertTrue(fuse.checks.any{it.contains("Не увеличивать номинал")})
        assertNull(TruckBulletinCatalog.lookup(family,"B110628 SPN 521317 FMI 5"))
        val hvac=MiniFullRepairCatalog.bulletin(family,"B11020E SPN 524218 FMI 20")!!
        assertTrue(hvac.checks.any{it.contains("привод климатической установки")})
    }
}
