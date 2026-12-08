package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniWabcoAuxRepairTest {
    @Test fun elexExistingPairsAndAliasesRemainEquivalent() {
        val edition=DisplayReferenceEdition.WABCO_ELEX
        val keys=WabcoElexReference.exportKeys()
        assertEquals(198,WabcoElexReference.count)
        assertEquals(396,keys.size)
        for(key in keys){
            val card=MiniWabcoAuxRepair.lookup(edition,key)
            assertNotNull(key,card)
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card!!.materials.isNotEmpty())
        }
        assertEquals(MiniFullRepairCatalog.display(edition,"4016-04"),MiniFullRepairCatalog.display(edition,"6426004"))
        assertTrue(MiniFullRepairCatalog.display(edition,"4016-04")!!.measurements.any{it.contains("9 В")})
        assertTrue(MiniFullRepairCatalog.display(edition,"2514-12")!!.wiring!!.contains("GIO13/3"))
        assertNull(MiniWabcoAuxRepair.lookup(edition,"1648-03"))
    }
    @Test fun routerExactScopeAndWiring() {
        val edition=DisplayReferenceEdition.WABCO_CAN_ROUTER
        val keys=WabcoRouterReference.exportKeys()
        val exact=keys.filter{WabcoRouterReference.lookup(it)!!.exactPair}
        assertEquals(19,keys.size)
        assertEquals(15,exact.size)
        for(key in exact){
            val card=MiniWabcoAuxRepair.lookup(edition,key)!!
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card.originalPageReviewed)
        }
        for(key in keys-exact.toSet())assertNull(MiniWabcoAuxRepair.lookup(edition,key))
        val out=MiniFullRepairCatalog.display(edition,"18104")!!
        assertTrue(out.checks.any{it.contains("F1 и F4")})
        assertTrue(out.wiring!!.contains("X1"))
        assertTrue(MiniFullRepairCatalog.display(edition,"18204")!!.checks.any{it.contains("F2 и F3")})
        assertTrue(MiniFullRepairCatalog.display(edition,"22005")!!.wiring!!.contains("1 CAN-L, 2 CAN-H"))
        assertTrue(MiniFullRepairCatalog.display(edition,"7803")!!.wiring!!.contains("Y: 1 питание"))
        assertNull(MiniWabcoAuxRepair.lookup(DisplayReferenceEdition.WABCO_E_READER,"25104"))
    }
}
