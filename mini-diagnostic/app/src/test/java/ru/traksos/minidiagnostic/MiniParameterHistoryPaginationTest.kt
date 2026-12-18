package ru.traksos.minidiagnostic

import java.io.File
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
    @Test fun supportExportIncludesEntireRetainedCapacity(){
        val files=(0 until MINI_PARAMETER_HISTORY_CAPACITY+5).map{File("params-$it.csv")}
        assertEquals(files.take(MINI_PARAMETER_HISTORY_CAPACITY),miniSupportParameterFiles(files))
    }
    @Test fun deletionFromLastPageClampsIndex(){
        assertEquals(0,1.coerceAtMost(miniHistoryLastPage(8)))
    }
}
