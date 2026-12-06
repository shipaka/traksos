package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaWorkshopScopeTest {
    @Test fun sameCodeDifferentEcuNeverCollapses() {
        val all = ScaniaWorkshopScope.candidates("EMS 135")
        assertEquals(2,all.size)
        val rail = ScaniaWorkshopScope.candidates("ems  135","2098547").single()
        val supply = ScaniaWorkshopScope.candidates("EMS 135","2110164").single()
        assertTrue(rail.description.contains("рампе"))
        assertTrue(supply.description.contains("питающей"))
        assertNotEquals(rail.family,supply.family)
        assertTrue(ScaniaWorkshopScope.candidates("EMS 135","0000000").isEmpty())
        assertTrue(ScaniaWorkshopScope.candidates("135").isEmpty())
    }
    @Test fun formatsAndSystemArePreserved() {
        assertEquals(setOf("bulletin:SCANIA_OPTICRUISE_1995","bulletin:SCANIA_EMS_S6"),ScaniaWorkshopScope.candidates("E004").map{it.family}.toSet())
        assertEquals("bulletin:SCANIA_OPTICRUISE_1995",ScaniaWorkshopScope.candidates("E004",system=TruckSystem.TRANSMISSION).single().family)
        assertEquals("bulletin:SCANIA_EMS_S6",ScaniaWorkshopScope.candidates("E004",system=TruckSystem.ENGINE).single().family)
        assertTrue(ScaniaWorkshopScope.candidates("3/2",system=TruckSystem.BRAKES).any { it.family=="bulletin:SCANIA_EBS2_BLINK" })
        assertTrue(ScaniaWorkshopScope.candidates("EMS 135",system=TruckSystem.BRAKES).isEmpty())
        assertTrue(ScaniaWorkshopScope.candidates("EMS\n135").isEmpty())
        assertNull(ScaniaWorkshopScope.normalizePart("209854"))
        assertNull(ScaniaWorkshopScope.normalizePart("X2098547"))
        assertNull(ScaniaWorkshopScope.normalizePart("２０９８５４７"))
        assertTrue(ScaniaWorkshopScope.candidates("EMS 135","209854").isEmpty())
    }
    @Test fun sharedPartCanHaveMultipleFamiliesAndUnknownEditionStaysManual() {
        val families = ScaniaWorkshopScope.familiesForPart("1548413")
        assertEquals(setOf("bulletin:SCANIA_GMS_1548413","bulletin:SCANIA_RET_1548413"),families.map{it.key}.toSet())
        assertTrue(ScaniaWorkshopScope.familiesForPart("2098547").size>=2)
        assertTrue(ScaniaWorkshopScope.familiesForPart("2098547").none{it.key=="bulletin:SCANIA_EMS_S6"})
        val row=ScaniaWorkshopScope.candidates("EMS 135","2098547").single()
        assertNotNull(MiniLinkedReferenceIndex.repairKey(row))
        assertNotNull(MiniRepairSnapshotBridge.forRow(row))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
