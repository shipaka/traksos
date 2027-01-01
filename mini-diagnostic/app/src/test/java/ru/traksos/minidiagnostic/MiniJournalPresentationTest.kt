package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJournalPresentationTest {
    @Test fun separateSessionAndStorageLimits(){
        val a=miniJournalCapacity(AutocomLocalJournal.MAX_SESSIONS*9/10,0)
        assertEquals(0.9f,a.sessions,0.001f)
        assertEquals(0f,a.storage,0.001f)
        assertTrue(a.nearLimit)
        assertFalse(a.full)
        val b=miniJournalCapacity(1,AutocomLocalJournal.MAX_TOTAL_BYTES)
        assertTrue(b.full)
        assertEquals(1f,b.storage,0.001f)
    }
    @Test fun invalidAndOverLimitValuesStayBounded(){
        val a=miniJournalCapacity(-1,-1)
        assertFalse(a.nearLimit)
        assertEquals(0f,a.sessions,0.001f)
        val b=miniJournalCapacity(AutocomLocalJournal.MAX_SESSIONS+1,Long.MAX_VALUE)
        assertEquals(1f,b.sessions,0.001f)
        assertEquals(1f,b.storage,0.001f)
    }
}
