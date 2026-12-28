package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHistoryLoadStateTest {
    @Test fun listFailureDoesNotSurviveJournalRevision(){
        val failed=MiniHistoryLoadState(3L,null).failed()
        assertTrue(failed.forTarget(3L,null).error)
        val refreshed=failed.forTarget(4L,null)
        assertFalse(refreshed.error)
        assertEquals(0,refreshed.attempt)
        assertEquals(4L,refreshed.revision)
    }

    @Test fun retryKeepsExactSelectedFileAndRevision(){
        for(file in listOf(null,"session-1.log")){
            val failed=MiniHistoryLoadState(3L,file).failed()
            val retried=failed.retry()
            assertFalse(retried.error)
            assertEquals(1,retried.attempt)
            assertEquals(3L,retried.revision)
            assertEquals(file,retried.fileKey)
            assertEquals(retried,retried.forTarget(3L,file))
            assertTrue(retried.failed().error)
            assertEquals(2,retried.failed().retry().attempt)
        }
    }

    @Test fun selectingAnotherFileOrReturningToListDiscardsFailure(){
        val failed=MiniHistoryLoadState(3L,"old.log").retry().failed()
        for(file in listOf(null,"new.log")){
            val reset=failed.forTarget(3L,file)
            assertFalse(reset.error)
            assertEquals(0,reset.attempt)
            assertEquals(file,reset.fileKey)
        }
    }
}
