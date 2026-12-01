package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDisplayGapQueueTest{
    @Test fun editionAndSpellingArePartOfKey(){
        val a=DisplayReferenceBatch.review(DisplayReferenceEdition.VIE_101,"999/99\n099/99\n999/99","vie-tebs")!!
        val keys=MiniDisplayGapQueue.plan(a,"vie-tebs")
        assertEquals(2,keys.size)
        val b=DisplayReferenceBatch.review(DisplayReferenceEdition.WABCO_E_OEM_EXACT,"999/99","zf-tebs-e")!!
        val more=MiniDisplayGapQueue.plan(b,"zf-tebs-e")
        val rows=MiniDisplayGapQueue.add(emptyList(),keys+more,1)!!
        assertEquals(3,rows.size)
        assertTrue(rows.all{it.observations==1})
        assertEquals(2,MiniDisplayGapQueue.add(rows,listOf(keys.first()),2)!!.first().observations)
    }
    @Test fun noCrossFamilyOrExactOrLongIdentifier(){
        val r=DisplayReferenceBatch.review(DisplayReferenceEdition.VIE_101,"5/5\n999/99\n12345678901234567","vie-tebs")!!
        assertEquals(listOf("999/99"),MiniDisplayGapQueue.plan(r,"vie-tebs").map{it.code})
        assertTrue(MiniDisplayGapQueue.plan(r,"zf-tebs-e").isEmpty())
        assertFalse(MiniDisplayGapQueue.safeCode("12345678901234567"))
        assertFalse(MiniDisplayGapQueue.safeCode("test only"))
    }
    @Test fun capacityIsAtomic(){
        val e=DisplayReferenceEdition.VIE_101
        val keys=(100..199).map{MiniDisplayGapKey(e,"vie-tebs",it.toString(),DisplayBatchStatus.NOT_FOUND)}
        val rows=keys.map{MiniDisplayGapEntry(it,1,1,1)}
        assertNull(MiniDisplayGapQueue.add(rows,listOf(keys.first(),keys.first().copy(code="999/99")),2))
        assertEquals(1,rows.first().observations)
    }
}
