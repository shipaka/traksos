package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniKnorrTebs4RepairTest {
    private val edition=DisplayReferenceEdition.KNORR_TEBS4
    @Test fun all125ExistingCodesHaveRepairCards() {
        val keys=KnorrTebs4Reference.exportKeys()
        assertEquals(125,keys.size)
        assertEquals(125,keys.toSet().size)
        for(key in keys){
            val card=MiniKnorrTebs4Repair.lookup(edition,key)
            assertNotNull(key,card)
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card!!.materials.isNotEmpty())
            assertFalse(card.originalPageReviewed)
        }
    }
    @Test fun measurementsAndScopeAreNotUniversal() {
        val weak=MiniFullRepairCatalog.display(edition,"33")!!
        assertTrue(weak.measurements.any{it.contains("4 км/ч")&&it.contains("8 км/ч")})
        assertTrue(weak.wiring!!.contains("180°"))
        assertTrue(MiniFullRepairCatalog.display(edition,"137")!!.measurements.isEmpty())
        assertTrue(MiniFullRepairCatalog.display(edition,"24")!!.measurements.isEmpty())
        for(key in listOf("61","121"))
            assertTrue(MiniFullRepairCatalog.display(edition,key)!!.measurements.any{it.contains("4,5 бар")})
        assertNull(MiniKnorrTebs4Repair.lookup(edition,"7"))
        assertNull(MiniKnorrTebs4Repair.lookup(edition,"033"))
        assertNull(MiniKnorrTebs4Repair.lookup(DisplayReferenceEdition.KNORR_G2_TD2077,"33"))
    }
}
