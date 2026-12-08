package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopRepairTest {
    @Test fun shacmanExistingScopedRowsReachWorkshopAndSnapshot() {
        val rows=TruckBulletinCatalog.entries.filter{it.family.name.startsWith("SHACMAN_")}
        assertTrue(rows.size>=260)
        for(r in rows) {
            val card=MiniFullRepairCatalog.bulletin(r.family,r.code)!!
            assertTrue(r.code,card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertEquals(card,MiniRepairSnapshotBridge.forRow(export))
        }
    }
    @Test fun wp12RailPinsAreConditionalAndNotGeneric() {
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.WEICHAI_EDC17,"131 P0192 SPN 157 FMI 4")!!
        assertTrue(card.wiring!!.contains("A07"))
        assertTrue(card.wiring!!.contains("A26"))
        assertTrue(card.wiring!!.contains("Только WP12 E40"))
        assertTrue(card.measurements.single().contains("5 В"))
        assertFalse(card.originalPageReviewed)
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.WEICHAI_EDC17,"SPN 157 FMI 4"))
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_ABS_NBR_REFERENCE,"131 P0192 SPN 157 FMI 4"))
    }
    @Test fun shacmanModelSelectionDoesNotEnableLiveRead() {
        val models=TruckCatalog.candidates.single{it.maker=="Shacman"}.families
        assertTrue(models.containsAll(listOf("F2000","F3000","X3000","X5000","X6000","H6000","M6000","L6000","H6000e","X9")))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
