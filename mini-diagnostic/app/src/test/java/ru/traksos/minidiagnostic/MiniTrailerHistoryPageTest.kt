package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTrailerHistoryPageTest {
    @Test fun allModernAndLegacyReportsRemainReachable(){
        val modern=(0 until 50).toList()
        val legacy=(0 until 50).map{"legacy-$it"}
        val pages=(0..miniReferenceLastPage(modern.size+legacy.size)).map{miniTrailerHistoryPage(modern,legacy,it)}
        assertEquals(modern,pages.flatMap{it.first})
        assertEquals(legacy,pages.flatMap{it.second})
        assertTrue(pages.all{it.first.size+it.second.size<=MINI_REFERENCE_PAGE_SIZE})
    }
    @Test fun boundaryAndEmptyPages(){
        assertEquals(listOf(12,13) to (0 until 10).toList(),miniTrailerHistoryPage((0 until 14).toList(),(0 until 20).toList(),1))
        assertEquals(emptyList<Int>() to emptyList<String>(),miniTrailerHistoryPage(emptyList<Int>(),emptyList<String>(),99))
        assertEquals(listOf(1) to emptyList<String>(),miniTrailerHistoryPage(listOf(1),emptyList<String>(),-1))
    }
}
