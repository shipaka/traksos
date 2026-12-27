package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverCodesTest {
    @Test fun onlyShortNonemptyListsExpandInPlace(){
        assertFalse(miniInlineCodes(0))
        for(count in 1..4)assertTrue(miniInlineCodes(count))
        for(count in listOf(5,9,13,39))assertFalse(miniInlineCodes(count))
    }

    @Test fun tappingAnotherOccurrenceSwitchesAndTappingAgainCloses(){
        val row=MiniScanBlock("MR","Двигатель",listOf("Код 42","Код 42"),true)
        val a=requireNotNull(miniDriverFault(row,0))
        val b=requireNotNull(miniDriverFault(row,1))
        val other=requireNotNull(miniDriverFault(row.copy(id="BS",title="Тормоза"),1))
        assertEquals(a.code,b.code)
        assertEquals(a,miniToggleFault(null,a))
        assertEquals(b,miniToggleFault(a,b))
        assertEquals(other,miniToggleFault(b,other))
        assertNull(miniToggleFault(other,other))
    }
}
