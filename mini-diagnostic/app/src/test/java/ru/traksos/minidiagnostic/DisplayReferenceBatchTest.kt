package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class DisplayReferenceBatchTest {
    @Test fun exactMatchesAndUnknownsStayWithinEdition(){
        val r=DisplayReferenceBatch.review(DisplayReferenceEdition.VIE_101,"5/5\n5/5\n005/05\n999/99","vie-tebs")!!
        assertEquals(3,r.rows.size)
        assertEquals(2,r.rows.first().occurrences)
        assertEquals(1,r.exact)
        assertEquals(2,r.unknown)
        assertFalse(r.outsideSelectedFamily)
        val other=DisplayReferenceBatch.review(DisplayReferenceEdition.VIE_101,"5/5","zf-tebs-e")!!
        assertTrue(other.outsideSelectedFamily)
    }
    @Test fun partialPairsNeverCountAsExact(){
        val r=DisplayReferenceBatch.review(DisplayReferenceEdition.WABCO_E,"003/05")!!
        assertEquals(0,r.exact)
        assertEquals(1,r.partial+r.unknown)
    }
    @Test fun preliminaryAndAuxiliarySourcesAreExplicit(){
        assertEquals(DisplayBatchSourceClass.PRELIMINARY,DisplayReferenceBatch.sourceClass(DisplayReferenceEdition.KNORR_G2_TD2077))
        assertEquals(DisplayBatchSourceClass.PRELIMINARY,DisplayReferenceBatch.sourceClass(DisplayReferenceEdition.HALDEX_TPMS2))
        assertEquals(DisplayBatchSourceClass.AUXILIARY,DisplayReferenceBatch.sourceClass(DisplayReferenceEdition.WABCO_ELEX))
    }
    @Test fun boundsAndExactText(){
        val edition=DisplayReferenceEdition.SORL_ABS_TESTER_36302900020
        val r=DisplayReferenceBatch.review(edition,"3.1 Нет Д №1\n3.1")!!
        assertEquals(1,r.exact);assertEquals(1,r.unknown)
        assertNull(DisplayReferenceBatch.review(edition,""))
        assertNull(DisplayReferenceBatch.review(edition,"a\u0000b"))
        assertNull(DisplayReferenceBatch.review(edition,"a".repeat(65)))
        assertNull(DisplayReferenceBatch.review(edition,List(65){"x"}.joinToString("\n")))
    }
}
