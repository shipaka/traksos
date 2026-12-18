package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class MiniParameterHistoryPaginationTest {
    @Test fun emptyAndSinglePage(){
        assertEquals(0,miniHistoryLastPage(0))
        assertEquals(0,miniHistoryLastPage(1))
        assertEquals(0,miniHistoryLastPage(8))
    }
    @Test fun nextPageAndMaximumHistory(){
        assertEquals(1,miniHistoryLastPage(9))
        assertEquals(1,miniHistoryLastPage(16))
        assertEquals(2,miniHistoryLastPage(17))
        assertEquals(24,miniHistoryLastPage(MINI_PARAMETER_HISTORY_CAPACITY))
    }
    @Test fun deletionFromLastPageClampsIndex(){
        assertEquals(0,1.coerceAtMost(miniHistoryLastPage(8)))
    }
}
