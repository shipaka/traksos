package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanRepairAuditTest {
    @Test fun allScopedRowsAreAuditedWithoutPromotingEvidence(){
        val rows=TechBaseReferenceSnapshot.rows().filter{ShacmanRepairAudit.includes(it.family)}
        val groups=ShacmanRepairAudit.coverage()
        assertTrue(rows.size>=1354)
        assertEquals(rows.size,groups.sumOf{it.total})
        assertEquals(rows.size,groups.sumOf{it.cards})
        assertTrue(groups.all{it.wiringCandidates<=it.cards&&it.measurementCandidates<=it.cards})
        assertEquals(0,groups.sumOf{it.reviewed})
        assertArrayEquals(ShacmanRepairAudit.encode(),ShacmanRepairAudit.encode())
        assertFalse(ShacmanRepairAudit.includes("bulletin:SCANIA_EMS_S6"))
        assertFalse(ShacmanRepairAudit.includes("vendor:SHACMAN_EXAMPLE"))
    }
    @Test fun fuelTemperatureIsNotRailPressure(){
        val r=MiniFullRepairCatalog.bulletin(BulletinFamily.WEICHAI_WISE13A_EXTENDED,"P01811C SPN 8420 FMI 2")!!
        assertTrue(r.checks.any{it.contains("датчик температуры топлива")})
        assertFalse(r.checks.any{it.contains("Сравнить заданное и фактическое давление рампы")})
    }
    @Test fun gasInjectionAndUegoAreNotDieselComponents(){
        val family=BulletinFamily.WEICHAI_OH6_NBR_REFERENCE
        val injector=MiniFullRepairCatalog.bulletin(family,"P0170 SPN 651 FMI 8")!!
        assertTrue(injector.checks.any{it.contains("газовым ТС")})
        val heater=MiniFullRepairCatalog.bulletin(family,"P0036 SPN 855 FMI 5")!!
        assertTrue(heater.checks.any{it.contains("кислородного датчика")})
        assertFalse(heater.checks.any{it.contains("предпускового подогрева")})
    }
    @Test fun ambiguousComponentNeverGetsPhysicalContacts(){
        val family=BulletinFamily.WEICHAI_EDC17
        val bad=TruckBulletinCode(family,"TEST SPN 190 FMI 2","Обороты неизвестного агрегата","https://example.org")
        assertNull(ShacmanWorkshopRepair.find(bad)!!.wiring)
        val row=TechBaseReferenceSnapshot.rows().single{it.family=="bulletin:WEICHAI_EDC17"&&it.code=="131 P0192 SPN 157 FMI 4"}
        val notes=ShacmanRepairAudit.notes(row,MiniRepairSnapshotBridge.forRow(row))
        assertTrue(notes.any{it.contains("условны")})
        assertTrue(notes.any{it.contains("сверить маркировку")})
    }
}
