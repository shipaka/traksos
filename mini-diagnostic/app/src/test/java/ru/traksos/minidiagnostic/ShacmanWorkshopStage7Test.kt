package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage7Test {
    @Test fun exactRecordsAndRepairBridge() {
        val rows=ShacmanWorkshopStage7.entries
        assertEquals(79,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows) {
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertNotNull(MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(r.code,card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun scopedCameraAndInjectionGuidance() {
        val camera=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_LKA_NBR_REFERENCE,"P150207 SPN 521323 FMI 4")!!
        assertTrue(camera.checks.any{it.contains("оборудовании")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.SHACMAN_ADAS_NBR_REFERENCE,"P150207 SPN 521323 FMI 4"))
        val injector=MiniFullRepairCatalog.bulletin(BulletinFamily.YUCHAI_DELPHI_REFERENCE,"P020A SPN 651 FMI 9")!!
        assertTrue(injector.checks.any{it.contains("не определять его по порядку SPN")})
        val ammonia=MiniFullRepairCatalog.bulletin(BulletinFamily.YUCHAI_DELPHI_REFERENCE,"P10EE SPN 3826 FMI 0")!!
        assertTrue(ammonia.checks.any{it.contains("прекратить эксплуатацию")})
    }
}
