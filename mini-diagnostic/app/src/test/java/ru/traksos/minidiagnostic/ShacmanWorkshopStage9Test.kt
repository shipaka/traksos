package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage9Test {
    @Test fun exactRecordsAndCompletedSourceFamilies(){
        val rows=ShacmanWorkshopStage9.entries
        assertEquals(61,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertEquals(21,TruckBulletinCatalog.entries.count{it.family==BulletinFamily.SHACMAN_DCDC_NBR_REFERENCE})
        assertEquals(40,TruckBulletinCatalog.entries.count{it.family==BulletinFamily.SHACMAN_LKA_NBR_REFERENCE})
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertNotNull(MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun batteryAndCoolingNeverFallThroughToRoutineWiringChecks(){
        val families=setOf(BulletinFamily.SHACMAN_BMS_NBR_REFERENCE,BulletinFamily.SHACMAN_BATTERY_COOLING_NBR_REFERENCE)
        for(r in ShacmanWorkshopStage9.entries.filter{it.family in families}){
            val card=MiniFullRepairCatalog.bulletin(r.family,r.code)!!
            assertTrue(card.checks.any{it.contains("высоковольтной безопасности")})
            assertFalse(card.checks.any{it.contains("Сопротивление и целостность")})
        }
        val pump=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_BATTERY_COOLING_NBR_REFERENCE,"C100402 SPN 522346 FMI 20")!!
        assertTrue(pump.checks.any{it.contains("Не запускать повторно насос")})
        val lka=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_LKA_NBR_REFERENCE,"U100E07 SPN 521324 FMI 7")!!
        assertTrue(lka.checks.any{it.contains("отправителя")})
    }
}
