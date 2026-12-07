package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage6Test {
    @Test fun exactPairsAndRepairCards() {
        val rows=ShacmanWorkshopStage6.entries
        assertEquals(72,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows) {
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun channelsDoNotImplyWheelOrPinout() {
        val ec=BulletinFamily.SHACMAN_ECAS_NBR_REFERENCE
        val eb=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val fa=BulletinFamily.FAST_AMT_EXTENDED
        val valve=MiniFullRepairCatalog.bulletin(ec,"P0502C0 SPN 704 FMI 5")!!
        assertTrue(valve.checks.any{it.contains("номер канала не задаёт ось")})
        val epm=MiniFullRepairCatalog.bulletin(eb,"B1C8A00 SPN 35484 FMI 0")!!
        assertTrue(epm.checks.any{it.contains("Номер EPM не равен номеру колеса")})
        val gear=MiniFullRepairCatalog.bulletin(fa,"P1A033A SPN 522334 FMI 20")!!
        assertTrue(gear.checks.any{it.contains("пару передач")})
        assertNull(TruckBulletinCatalog.lookup(fa,"P1A033A SPN 522334 FMI 5"))
        assertNull(TruckBulletinCatalog.lookup(ec,"P1A033A SPN 522334 FMI 20"))
    }
}
