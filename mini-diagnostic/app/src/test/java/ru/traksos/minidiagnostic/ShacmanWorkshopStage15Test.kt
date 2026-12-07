package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage15Test {
    @Test fun exactSteeringRecordsAndResearchScope(){
        val family=BulletinFamily.SHACMAN_STEERING_NBR_REFERENCE
        val rows=ShacmanWorkshopStage15.entries
        assertEquals(156,rows.size)
        assertEquals(156,rows.distinctBy{it.code}.size)
        assertEquals(9,rows.map{it.source}.distinct().size)
        assertNull(TruckBulletinCatalog.lookup(family,"A80010 SPN 16 FMI 16"))
        assertNull(TruckBulletinCatalog.lookup(family,"A80010 SPN 168 FMI 16"))
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertEquals(TruckSystem.VEHICLE_CONTROL,MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.any{it.contains("безопасно прекратить движение")})
            assertTrue(card.checks.any{it.contains("высоковольтной безопасности")})
            assertFalse(card.checks.any{it.contains("Сопротивление и целостность")})
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun specialCasesDoNotBecomeGenericElectricalTests(){
        val family=BulletinFamily.SHACMAN_STEERING_NBR_REFERENCE
        val phase=MiniFullRepairCatalog.bulletin(family,"P1A01DC SPN 522360 FMI 9")!!
        assertTrue(phase.checks.any{it.contains("не измерять силовые цепи самостоятельно")})
        val mechanical=MiniFullRepairCatalog.bulletin(family,"08F0FF SPN 520200 FMI 31")!!
        assertTrue(mechanical.checks.any{it.contains("Механический и гидравлический дефект")})
        val calibration=MiniFullRepairCatalog.bulletin(family,"10F0ED SPN 520208 FMI 13")!!
        assertTrue(calibration.checks.any{it.contains("не выполнять калибровку")})
    }
}
