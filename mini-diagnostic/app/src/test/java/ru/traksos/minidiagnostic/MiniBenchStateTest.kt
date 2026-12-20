package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniBenchStateTest {
    private val spp=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"test")
    private val ble=MiniBenchResult(MiniBenchOutcome.BLE_ROUND_TRIP,"test")
    @Test fun noAdapterNoStart() {
        val s=MiniBenchState()
        assertEquals(s,s.begin())
    }
    @Test fun oldCallbackRejectedAfterSwitch() {
        val a=MiniBenchState().select(MiniAdapterKind.AUTOCOM).begin()
        val b=a.select(MiniAdapterKind.TRAKSOS).begin()
        assertEquals(b,b.complete(a.epoch,MiniAdapterKind.AUTOCOM,spp))
        assertEquals(b,b.complete(b.epoch,MiniAdapterKind.TRAKSOS,spp))
        assertEquals(ble,b.complete(b.epoch,MiniAdapterKind.TRAKSOS,ble).result)
    }
    @Test fun cancelledCheckRejectsLateReply() {
        val a=MiniBenchState().select(MiniAdapterKind.AUTOCOM).begin()
        val b=a.cancel()
        assertEquals(MiniBenchOutcome.CANCELLED,b.result?.outcome)
        assertEquals(b,b.complete(a.epoch,MiniAdapterKind.AUTOCOM,spp))
    }
    @Test fun finishedCheckCannotAuthorizeEcu() {
        val a=MiniBenchState().select(MiniAdapterKind.AUTOCOM).begin()
        val b=a.complete(a.epoch,MiniAdapterKind.AUTOCOM,spp)
        assertEquals(MiniBenchPhase.FINISHED,b.phase)
        assertFalse(b.liveEcuAllowed())
        assertEquals(b,b.complete(a.epoch,MiniAdapterKind.AUTOCOM,spp))
    }
    @Test fun newCheckClearsPreviousResult() {
        val a=MiniBenchState().select(MiniAdapterKind.TRAKSOS).begin()
        val b=a.complete(a.epoch,MiniAdapterKind.TRAKSOS,ble).begin()
        assertNull(b.result)
        assertTrue(b.epoch>a.epoch)
        assertEquals(MiniBenchPhase.RUNNING,b.phase)
    }

    @Test fun journalFailureDoesNotRewriteObservedTransportOutcome() {
        val result=spp.journalFinalized(false,"saved","not saved")
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,result.outcome)
        assertTrue(result.journalIssue)
        assertTrue(result.message.endsWith("not saved"))
        val finished=MiniBenchState().select(MiniAdapterKind.AUTOCOM).begin().let {
            it.complete(it.epoch,MiniAdapterKind.AUTOCOM,result)
        }
        assertTrue(finished.result!!.journalIssue)
        assertFalse(finished.liveEcuAllowed())
    }
    @Test fun journalIssueIsStickyEvenIfTerminalWriteSucceeds() {
        val prior=MiniBenchResult(MiniBenchOutcome.FAILED,"storage",journalIssue=true)
        assertTrue(prior.journalFinalized(true,"terminal written","failed").journalIssue)
        assertFalse(spp.journalFinalized(true,"saved","failed").journalIssue)
    }
}
