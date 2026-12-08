package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MiniParameterHistoryFilterTest {
    private val demo=File("params-DEMO-100-a.csv")
    private val ecu=File("params-VERIFIED_ECU-200-b.csv")
    private val partial=File("params-DEMO-300-c.partial.csv")
    private val files=listOf(partial,ecu,demo)

    @Test fun originAndRecoveredFiltersKeepExactFiles(){
        assertEquals(files,miniParameterHistoryPage(files,MiniParameterHistoryFilter.ALL,0).second)
        assertEquals(listOf(partial,demo),miniParameterHistoryPage(files,MiniParameterHistoryFilter.DEMO,0).second)
        assertEquals(listOf(ecu),miniParameterHistoryPage(files,MiniParameterHistoryFilter.ECU,0).second)
        assertEquals(listOf(partial),miniParameterHistoryPage(files,MiniParameterHistoryFilter.RECOVERED,0).second)
    }

    @Test fun paginationClampsAfterDeletionAndFilter(){
        val many=(1..17).map{File("params-DEMO-$it-a.csv")}
        assertEquals(2,miniParameterHistoryPage(many,MiniParameterHistoryFilter.ALL,99).first)
        assertEquals(1,miniParameterHistoryPage(many,MiniParameterHistoryFilter.ALL,2).second.size)
        assertEquals(1,miniParameterHistoryPage(many.dropLast(1),MiniParameterHistoryFilter.ALL,2).first)
        assertEquals(0,miniParameterHistoryPage(many,MiniParameterHistoryFilter.ECU,2).first)
        assertTrue(miniParameterHistoryPage(many,MiniParameterHistoryFilter.ECU,2).second.isEmpty())
    }

    @Test fun filtersNeverChangeStoredOrdering(){
        assertEquals(listOf(partial,demo),miniParameterHistoryPage(files,MiniParameterHistoryFilter.DEMO,-1).second)
        assertEquals(files,miniParameterHistoryPage(files,MiniParameterHistoryFilter.ALL,0).second)
    }
}
