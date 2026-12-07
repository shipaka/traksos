package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage8Test {
    @Test fun exactRecordsAndRepairBridge(){
        val rows=ShacmanWorkshopStage8.entries
        assertEquals(87,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows){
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
    @Test fun highVoltageCardsNeverUseOrdinaryElectricalTests(){
        val families=setOf(BulletinFamily.SHACMAN_DCDC_NBR_REFERENCE,BulletinFamily.SHACMAN_EMBEDDED_NBR_REFERENCE)
        for(r in ShacmanWorkshopStage8.entries.filter{it.family in families}){
            val card=MiniFullRepairCatalog.bulletin(r.family,r.code)!!
            assertTrue(card.checks.any{it.contains("высоковольтной безопасности")})
            assertFalse(card.checks.any{it.contains("Сопротивление и целостность")})
        }
        val oil=MiniFullRepairCatalog.bulletin(BulletinFamily.WEICHAI_WISE11_BOSCH_NBR_REFERENCE,"P0520 SPN 411 FMI 18")!!
        assertTrue(oil.checks.any{it.contains("остановить двигатель")})
        val audio=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_MMI_NBR_REFERENCE,"B120007 SPN 521108 FMI 5")!!
        assertTrue(audio.checks.any{it.contains("не обязательно является массой кузова")})
    }
}
