package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniBlockPagesTest {
    @Test fun pagesPreserveEveryOccurrenceAndClampAfterFiltering(){
        for(count in listOf(0,1,4,5,6,9,27,39,97,321)){
            val first=MiniResultSlice(count,-1)
            assertEquals(0,first.page)
            val all=(0..first.last).flatMap{page->
                val slice=MiniResultSlice(count,page)
                assertTrue(slice.indices.count()<=5)
                slice.indices.toList()
            }
            assertEquals((0 until count).toList(),all)
            assertEquals(first.last,MiniResultSlice(count,Int.MAX_VALUE).page)
        }
    }

    @Test fun faultsLeadWithOriginalBlockAndDoNotDisplaceCurrentResultsWithOldOnes(){
        val rows=listOf(
            MiniScanBlock("old","Ранее",listOf("Код 42"),true),
            MiniScanBlock("clean","Приборы",emptyList(),true),
            MiniScanBlock("empty","КПП",emptyList(),false,readNote=CdpReadObservation.NO_DATA.label),
            MiniScanBlock("one","Тормоза",listOf("Код 42","Код 42"),true),
            MiniScanBlock("two","Двигатель",listOf("Код 42"),false)
        )
        val board=miniBlockBoard(rows,emptyList(),null,false,false,oldIds=setOf("old"))
        val visible=miniResultGroups(board.items,MiniBlockFilter.ALL,false)
        assertEquals(3,board.codes)
        assertEquals(listOf("one","two","clean","empty","old"),visible.map{it.second.id})
        assertEquals("Предыдущее чтение",visible.last().first)
        assertEquals(listOf("one","two","old"),miniResultGroups(board.items,MiniBlockFilter.CODES,false).map{it.second.id})
        assertEquals("empty",miniResultGroups(board.items,MiniBlockFilter.MISSING,false).single().second.id)
        val live=miniBlockBoard(rows,emptyList(),"one",true,false)
        assertEquals(rows.map{it.id},miniResultGroups(live.items,MiniBlockFilter.ALL,true).map{it.second.id})
    }

    @Test fun ambiguousMeaningsStayTogetherAndHistoryUsesTheVehicleForLookup(){
        val row=MiniScanBlock("MR","Двигатель",listOf("Код 42"),true)
        val fault=requireNotNull(miniDriverFault(row,0)).copy(description="Кратко\nПодробнее\nУточнение",referenceOnly=false)
        assertEquals("Кратко" to "Подробнее\nУточнение",miniFaultDescription(fault))
        assertEquals(fault.description to "",miniFaultDescription(fault.copy(ambiguous=true)))
        assertEquals(fault.description to "",miniFaultDescription(fault.copy(referenceOnly=true)))
        assertEquals("SCANIA",MiniCardLookup.make("История · 02.01.2027\nScania · G · 2011"))
    }

    @Test fun losingManualAccessClosesThePickerButKeepsTheCompletedReport(){
        val driver=MiniDriverSearch()
        driver.page=MiniSearchPage.MANUAL
        driver.leaveRestrictedPage()
        assertEquals(MiniSearchPage.HOME,driver.page)
        driver.picker=DriverPickerState(byDiagram=true)
        driver.page=MiniSearchPage.TRUCK
        driver.leaveRestrictedPage()
        assertEquals(MiniSearchPage.KIND,driver.page)
        assertFalse(driver.picker.byDiagram)
        driver.manualPlan=true
        driver.select(MiniDriverPlan.trailer(false))
        driver.showResult=true
        driver.leaveRestrictedPage()
        assertTrue(driver.showResult)
        assertEquals(MiniSearchPage.REVIEW,driver.page)
        driver.showResult=false
        driver.leaveRestrictedPage()
        assertEquals(MiniSearchPage.KIND,driver.page)
        driver.select(MiniDriverPlan.trailer(false))
        driver.tuning=true
        driver.leaveRestrictedPage()
        assertFalse(driver.tuning)
        assertEquals(MiniSearchPage.REVIEW,driver.page)
    }
}
