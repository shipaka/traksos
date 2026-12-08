package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHaldexEb4RepairTest {
    private val edition=DisplayReferenceEdition.HALDEX_EB4_DIAG_EXAMPLE
    @Test fun allExactAliasesReachCards() {
        val keys=HaldexEb4DiagReference.exportKeys()
        assertEquals(75,keys.size)
        assertEquals(31,HaldexEb4DiagReference.count)
        for(key in keys) {
            val card=MiniHaldexEb4Repair.lookup(edition,key)
            assertNotNull(key,card)
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card!!.originalPageReviewed)
            assertTrue(card.materials.isNotEmpty())
        }
        assertEquals(31,keys.map{MiniHaldexEb4Repair.lookup(edition,it)}.toSet().size)
    }
    @Test fun exactExampleAndAliasesShareMeasurements() {
        val sensor=MiniFullRepairCatalog.display(edition,"0x01")!!
        assertEquals(sensor,MiniFullRepairCatalog.display(edition,"S1A continuity"))
        assertEquals(sensor,MiniFullRepairCatalog.display(edition,"Wheel sensor 1A continuity"))
        assertEquals(sensor,MiniFullRepairCatalog.display(edition,"0X01"))
        assertTrue(sensor.measurements.any{it.contains("2,4 кОм")})
        assertTrue(sensor.measurements.any{it.contains("0,2 В AC")})
        assertTrue(MiniFullRepairCatalog.display(edition,"0x09")!!.measurements.isEmpty())
        assertNull(MiniHaldexEb4Repair.lookup(edition,"0x3B"))
        assertNull(MiniHaldexEb4Repair.lookup(edition,"01"))
        assertNull(MiniHaldexEb4Repair.lookup(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"0x01"))
    }
    @Test fun conditionalLiningWearValuesNeverBecomeBrakeCoilNorms() {
        val aux=MiniFullRepairCatalog.display(edition,"AUX 4 SC")!!
        assertTrue(aux.measurements.any{it.contains("844 361")&&it.contains("4,7 кОм")})
        assertTrue(aux.wiring!!.contains("Не подавать"))
        assertTrue(MiniFullRepairCatalog.display(edition,"BRK apply master electric failure")!!.measurements.isEmpty())
        assertTrue(MiniFullRepairCatalog.display(edition,"External TPMS")!!.checks.any{it.contains("TPMS 2.0")})
        assertTrue(MiniFullRepairCatalog.display(edition,"Soft Docking")!!.checks.any{it.contains("не определяет")})
    }
}
