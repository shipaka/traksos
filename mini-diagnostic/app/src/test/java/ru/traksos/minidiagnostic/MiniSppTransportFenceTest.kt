package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class MiniSppTransportFenceTest {
    @Test fun onlyOneOwnerUntilSuccessfulClose() {
        val fence=MiniSppTransportFence()
        val screen=requireNotNull(fence.acquire())
        assertNull(fence.acquire())
        var closes=0
        assertTrue(fence.release(screen){closes++})
        assertEquals(1,closes)
        val service=requireNotNull(fence.acquire())
        assertNotSame(screen,service)
        assertFalse(fence.release(screen){fail("stale owner must never call close")})
        assertNull(fence.acquire())
        assertTrue(fence.release(service){closes++})
        assertEquals(2,closes)
    }

    @Test fun creationFailureReleasesReservationWithoutSocket() {
        val fence=MiniSppTransportFence()
        assertTrue(fence.release(requireNotNull(fence.acquire())){})
        assertNotNull(fence.acquire())
    }

    @Test fun closeExceptionPermanentlyBlocksThisFence() {
        val fence=MiniSppTransportFence()
        val old=requireNotNull(fence.acquire())
        assertFalse(fence.release(old){throw IOException("close failed")})
        assertTrue(fence.closeUnconfirmed())
        assertNull(fence.acquire())
        assertFalse(fence.release(old){fail("no automatic second close or reset")})
        assertEquals(MiniSppTransportFence.CLOSE_UNCONFIRMED,fence.unavailableMessage())
    }

    @Test fun secondOwnerCannotAcquireWhileCloseInProgress() {
        val fence=MiniSppTransportFence()
        val old=requireNotNull(fence.acquire())
        val entered=CountDownLatch(1)
        val leave=CountDownLatch(1)
        val requested=CountDownLatch(1)
        val done=CountDownLatch(1)
        val acquired=AtomicReference<MiniSppTransportFence.Lease?>()
        val closeThread=Thread {
            fence.release(old){
                entered.countDown()
                check(leave.await(5,TimeUnit.SECONDS))
                throw IOException("close failed")
            }
        }
        val acquireThread=Thread {
            requested.countDown()
            acquired.set(fence.acquire())
            done.countDown()
        }
        closeThread.start()
        try {
            assertTrue(entered.await(5,TimeUnit.SECONDS))
            acquireThread.start()
            assertTrue(requested.await(5,TimeUnit.SECONDS))
            assertFalse(done.await(100,TimeUnit.MILLISECONDS))
        } finally {
            leave.countDown()
            closeThread.join(5000)
            acquireThread.join(5000)
        }
        assertTrue(done.await(5,TimeUnit.SECONDS))
        assertNull(acquired.get())
        assertTrue(fence.closeUnconfirmed())
    }

    @Test fun failedCloseCannotBecomeSuccessfulTerminalEvenWithSavedJournal() {
        val close=MiniSppCloseResult(socketClosed=false)
        assertFalse(close.safeToContinue)
        assertTrue(close.journalSaved)
        assertEquals("FAILED",close.terminal("SPP_CONNECTED"))
        assertEquals("SPP_CLOSE_UNCONFIRMED original evidence",close.detail("original evidence"))
        val result=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"original evidence")
            .transportFinalized(close.socketClosed).journalFinalized(close.journalSaved,"saved","not saved")
        assertEquals(MiniBenchOutcome.FAILED,result.outcome)
        assertTrue(result.transportIssue)
        assertFalse(result.journalIssue)
        assertTrue(result.message.startsWith("original evidence"))
        assertTrue(result.message.endsWith("saved"))
        assertNull(MiniReconnectPolicy().afterFailure(100,result.transportIssue||result.journalIssue).dueMs)
    }

    @Test fun successfulCloseDoesNotHideStorageFailure() {
        val close=MiniSppCloseResult(socketClosed=true,journalSaved=false)
        assertFalse(close.safeToContinue)
        assertEquals("SPP_CONNECTED",close.terminal("SPP_CONNECTED"))
        assertEquals("original evidence",close.detail("original evidence"))
        assertTrue(close.note().contains("журнала"))
        val result=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"evidence")
            .transportFinalized(close.socketClosed).journalFinalized(close.journalSaved,"saved","not saved")
        assertFalse(result.transportIssue)
        assertTrue(result.journalIssue)
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,result.outcome)
    }
}
