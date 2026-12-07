package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage14Test {
    @Test fun exactRecordsAndRepairBridge(){
        val rows=ShacmanWorkshopStage14.entries
        assertEquals(69,rows.size)
        assertEquals(36,rows.count{it.family==BulletinFamily.SHACMAN_MOTOR_CONTROLLER_NBR_REFERENCE})
        assertEquals(33,rows.count{it.family==BulletinFamily.SHACMAN_TEL_NBR_REFERENCE})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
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
    @Test fun highVoltageAndOptionalEquipmentRemainScoped(){
        val motor=BulletinFamily.SHACMAN_MOTOR_CONTROLLER_NBR_REFERENCE
        val tel=BulletinFamily.SHACMAN_TEL_NBR_REFERENCE
        for(r in ShacmanWorkshopStage14.entries.filter{it.family==motor}){
            val card=MiniFullRepairCatalog.bulletin(motor,r.code)!!
            assertTrue(card.checks.any{it.contains("высоковольтной безопасности")})
            assertFalse(card.checks.any{it.contains("Сопротивление и целостность")})
        }
        val phase=MiniFullRepairCatalog.bulletin(motor,"P1A0120 SPN 522321 FMI 20")!!
        assertTrue(phase.checks.any{it.contains("силовой выход")})
        assertNull(TruckBulletinCatalog.lookup(tel,"B100006 SPN 521183 FMI 12"))
        val net=MiniFullRepairCatalog.bulletin(tel,"U100A15 SPN 521077 FMI 21")!!
        assertTrue(net.checks.any{it.contains("источник сообщения")})
        assertNull(TruckBulletinCatalog.lookup(tel,"U100A15 SPN 521077 FMI 20"))
    }
}
