package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDisplayGapRecheckTest {
    private fun row(edition:DisplayReferenceEdition,code:String,target:String?=null,
        status:DisplayBatchStatus=DisplayBatchStatus.NOT_FOUND)=
        MiniDisplayGapEntry(MiniDisplayGapKey(edition,target,code,status),1,2,7)
    @Test fun reevaluationPreservesOriginalObservation(){
        val exact=row(DisplayReferenceEdition.VIE_101,"5/5","vie-tebs")
        val missing=row(DisplayReferenceEdition.VIE_101,"999/99","vie-tebs")
        val partial=row(DisplayReferenceEdition.WABCO_E,"003/05","zf-tebs-e")
        val input=listOf(exact,missing,partial)
        val r=MiniDisplayGapRecheck.review(input)
        assertEquals(1,r.exact);assertEquals(1,r.unknown);assertEquals(1,r.partial)
        assertEquals(input,r.rows.map{it.original})
        assertEquals(listOf(missing,partial),r.pendingSnapshot())
        assertEquals(7,exact.observations)
        assertEquals(DisplayBatchStatus.NOT_FOUND,exact.key.status)
    }
    @Test fun noCrossEditionOrFamilyLookup(){
        val other=row(DisplayReferenceEdition.VIE_101,"005/05","vie-tebs")
        val wrong=row(DisplayReferenceEdition.VIE_101,"5/5","zf-tebs-e")
        val r=MiniDisplayGapRecheck.review(listOf(other,wrong))
        assertEquals(1,r.outside);assertEquals(1,r.unknown);assertEquals(0,r.exact)
        assertEquals(listOf(other),r.pendingSnapshot())
    }
    @Test fun emptyHistoryIsValid(){
        assertTrue(MiniDisplayGapRecheck.review(emptyList()).pendingSnapshot().isEmpty())
    }
}
