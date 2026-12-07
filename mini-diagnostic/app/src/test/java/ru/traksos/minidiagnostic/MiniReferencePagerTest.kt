package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReferencePagerTest {
    @Test fun pageBoundaries(){
        assertEquals(0,miniReferenceLastPage(0))
        assertEquals(0,miniReferenceLastPage(12))
        assertEquals(1,miniReferenceLastPage(13))
        assertEquals(1,miniReferenceLastPage(24))
        assertEquals(2,miniReferenceLastPage(25))
        assertEquals(6,miniReferenceLastPage(100,15))
    }

    @Test fun allRowsRemainReachable(){
        val rows=(1..137).toList()
        val actual=(0..miniReferenceLastPage(rows.size)).flatMap{page->
            rows.drop(page*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE)
        }
        assertEquals(rows,actual)
    }

    @Test fun catalogSearchUsesDisplayLabels(){
        assertTrue(miniReferenceTitleMatches("WABCO EBS 480 102","wabco 480"))
        assertFalse(miniReferenceTitleMatches("WABCO EBS 480 102","knorr"))
        assertTrue(miniReferenceTitleMatches("КамАЗ",""))
    }
}
