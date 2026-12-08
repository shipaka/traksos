package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHaldexGen1RepairTest {
    private val edition=DisplayReferenceEdition.HALDEX_GEN1_2005
    @Test fun allExistingKeysReachDedicatedCards() {
        val keys=HaldexEarlyReference.exportKeys()
        assertEquals(73,keys.size)
        keys.forEach { key ->
            val card=MiniHaldexGen1Repair.lookup(edition,key)
            assertNotNull(key,card)
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card!!.originalPageReviewed)
            assertTrue(card.materials.isNotEmpty())
        }
    }
    @Test fun earlyThresholdAndConnectorIsolation() {
        val low=MiniFullRepairCatalog.display(edition,"PWR LO VOLT")!!
        assertTrue(low.measurements.any{it.contains("19 В")})
        assertFalse(low.measurements.any{it.contains("8 В")})
        val gen3=MiniFullRepairCatalog.display(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"PWR LO VOLT")!!
        assertTrue(gen3.measurements.any{it.contains("8 В")})
        val wheel=MiniFullRepairCatalog.display(edition,"S1B SIGNAL")!!
        assertTrue(wheel.measurements.any{it.contains("2,4 кОм")})
        assertTrue(wheel.wiring!!.contains("S1B"))
        val can=MiniFullRepairCatalog.display(edition,"TOWED CAN DEMAND LOSS")!!
        assertTrue(can.wiring!!.contains("6 — CAN-H"))
        assertTrue(can.wiring!!.contains("7 — CAN-L"))
        assertNull(MiniHaldexGen1Repair.lookup(DisplayReferenceEdition.HALDEX_GEN3_INFO1,"S1B SIGNAL"))
        assertNull(MiniHaldexGen1Repair.lookup(edition,"S3A CONT"))
    }
    @Test fun auxiliaryResistanceIsNotBrakeCoilResistance() {
        val aux=MiniFullRepairCatalog.display(edition,"AUX1")!!
        assertTrue(aux.measurements.any{it.contains("79")&&it.contains("96")&&it.contains("подтверждения")})
        val brake=MiniFullRepairCatalog.display(edition,"BRK APPLY SC")!!
        assertTrue(brake.measurements.isEmpty())
        val slave=MiniFullRepairCatalog.display(edition,"SLAVE VALVE CABLE")!!
        assertTrue(slave.wiring!!.contains("4S/3M"))
    }
}
