package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHaldexModalRepairTest {
    private val edition=DisplayReferenceEdition.HALDEX_MODAL_MODULAR
    @Test fun allExistingExactKeysHaveCards() {
        val keys=HaldexModalReference.exportKeys()
        assertEquals(52,keys.size)
        assertEquals(52,keys.toSet().size)
        for(key in keys) {
            val card=MiniHaldexModalRepair.lookup(edition,key)
            assertNotNull(key,card)
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card!!.originalPageReviewed)
            assertTrue(card.materials.isNotEmpty())
        }
    }
    @Test fun normsAndAmbiguitiesAreScoped() {
        val wheel=MiniFullRepairCatalog.display(edition,"01")!!
        assertTrue(wheel.measurements.any{it.contains("980–2350")})
        assertTrue(wheel.wiring!!.contains("расходятся"))
        val coil=MiniFullRepairCatalog.display(edition,"61")!!
        assertTrue(coil.measurements.any{it.contains("12–20 Ом")&&it.contains("24 В")})
        assertTrue(coil.measurements.any{it.contains("3,75–6,25 Ом")&&it.contains("12 В")})
        assertTrue(coil.measurements.any{it.contains("обоих концов")&&it.contains("10 МОм")})
        assertTrue(MiniFullRepairCatalog.display(edition,"OA")!!.measurements.isEmpty())
        val low=MiniFullRepairCatalog.display(edition,"90")!!
        assertTrue(low.measurements.any{it.contains("18 В")&&it.contains("9 В")})
        val high=MiniFullRepairCatalog.display(edition,"92")!!
        assertTrue(high.measurements.any{it.contains("32 В")&&it.contains("не использовать")})
        assertFalse(high.measurements.any{it.contains("16 В")})
    }
    @Test fun displayStatesAndOtherGenerationsAreNotFaults() {
        for(key in listOf("00","07","88","CA","CC","A1","37","1","0A"))
            assertNull(key,MiniHaldexModalRepair.lookup(edition,key))
        assertNull(MiniHaldexModalRepair.lookup(DisplayReferenceEdition.HALDEX_GEN1_2005,"01"))
        assertNull(MiniHaldexModalRepair.lookup(DisplayReferenceEdition.HALDEX_EB4_DIAG_EXAMPLE,"01"))
    }
}
