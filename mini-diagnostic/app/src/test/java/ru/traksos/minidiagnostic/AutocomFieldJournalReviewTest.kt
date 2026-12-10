package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomFieldJournalReviewTest {
    // Sanitized field capture from 03.12.2026; UUID and wall-clock date replaced.
    private val observed="""TRAKSOS AUTOCOM JOURNAL v1
Raw adapter observations; not verified ECU diagnostics.

--- SESSION 00000000-0000-0000-0000-000000000001.log ---
START UTC_EPOCH_MS=0 MODE=identity
418 EVENT SPP_CONNECTED
425 TX_ATTEMPT 2A 32 30 41 0D
426 EVENT TX_OK
468 RX 2A 43 44 50 2B 0D
576 TX_ATTEMPT 2A 32 30 31 0D
582 EVENT TX_OK
625 RX 2A 33 32 30 31 0D
746 END SPP_CONNECTED Model and firmware obtained; adapter only.
"""
    private fun review(s:String)=AutocomFieldJournalReview.review(s.byteInputStream())
    @Test fun physicalCaptureMatchesIdentity(){
        val r=review(observed)
        assertFalse(r.limited)
        assertEquals(0,r.rejected)
        val session=r.sessions.single()
        assertEquals("identity",session.mode)
        assertEquals(listOf(BenchMetaKey.DEVICE,BenchMetaKey.FIRMWARE),session.observations.map{it.key})
        assertEquals(listOf("CDP+","3201"),session.observations.map{it.value})
    }
    @Test fun discoveryPreflightEventsRemainCompatibleWithRealIdentityCapture(){
        for(event in listOf("DISCOVERY_CANCELLED","DISCOVERY_CANCEL_UNCONFIRMED","DISCOVERY_CANCEL_PERMISSION_MISSING")){
            val r=review(observed.replace("418 EVENT SPP_CONNECTED","1 EVENT $event\n418 EVENT SPP_CONNECTED"))
            assertEquals(0,r.rejected)
            assertEquals(listOf("CDP+","3201"),r.sessions.single().observations.map{it.value})
        }
    }
    @Test fun misplacedOrRepeatedDiscoveryEventsCannotValidateCapture(){
        val misplaced=review(observed.replace("418 EVENT SPP_CONNECTED","418 EVENT SPP_CONNECTED\n419 EVENT DISCOVERY_CANCELLED"))
        assertEquals(AutocomFieldJournalReview.Rejection.INVALID_EVENT,misplaced.failures.single().reason)
        assertTrue(misplaced.sessions.isEmpty())
        val repeated=review(observed.replace("418 EVENT SPP_CONNECTED","1 EVENT DISCOVERY_CANCELLED\n2 EVENT DISCOVERY_CANCEL_UNCONFIRMED\n418 EVENT SPP_CONNECTED"))
        assertEquals(AutocomFieldJournalReview.Rejection.DUPLICATE_EVENT,repeated.failures.single().reason)
        assertTrue(repeated.sessions.isEmpty())
    }
    @Test fun discoveryPreflightIsNotConnectionOrReplyEvidence(){
        val r=review(observed.replace("418 EVENT SPP_CONNECTED","1 EVENT DISCOVERY_CANCELLED"))
        assertEquals(AutocomFieldJournalReview.Rejection.NO_LINK,r.failures.single().reason)
        assertTrue(r.sessions.isEmpty())
    }
    @Test fun fragmentedRxPreservesReply(){
        val r=review(observed.replace("625 RX 2A 33 32 30 31 0D","625 RX 2A 33\n626 RX 32 30 31 0D"))
        assertEquals("3201",r.sessions.single().observations.last().value)
    }
    @Test fun missingTxConfirmationRejects(){
        val r=review(observed.replace("582 EVENT TX_OK\n",""))
        assertEquals(1,r.rejected)
        assertTrue(r.sessions.isEmpty())
    }
    @Test fun truncatedSessionRejects(){
        val r=review(observed.substringBefore("746 END"))
        assertEquals(1,r.rejected)
        assertTrue(r.sessions.isEmpty())
    }
    @Test fun unexpectedCommandRejects(){
        val r=review(observed.replace("576 TX_ATTEMPT 2A 32 30 31 0D","576 TX_ATTEMPT 2A 32 30 33 0D"))
        assertEquals(1,r.rejected)
        assertTrue(r.sessions.isEmpty())
    }
    @Test fun responseBeyondTimeoutRejects(){
        val r=review(observed.replace("625 RX","3000 RX").replace("746 END","3100 END"))
        assertEquals(1,r.rejected)
        assertTrue(r.sessions.isEmpty())
    }
    @Test fun concatenatedSessionsDoNotCrossAssociate(){
        val second=observed.substringAfter("--- SESSION ").replace("00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002")
        val r=review(observed.substringBefore("625 RX")+"--- SESSION "+second)
        assertEquals(1,r.rejected)
        assertEquals(1,r.sessions.size)
    }
    @Test fun fullMetadataOnlyMatchesItsOwnSequence(){
        val r=review(observed.replace("MODE=identity","MODE=metadata").replace(
            "576 TX_ATTEMPT","500 TX_ATTEMPT 2A 32 30 30 0D\n501 EVENT TX_OK\n520 RX 2A 31 20 31 32 33 34 0D\n576 TX_ATTEMPT"
        ).replace("746 END","660 TX_ATTEMPT 2A 32 30 33 0D\n661 EVENT TX_OK\n690 RX 2A 31 20 32 34 30 30 0D\n746 END"))
        assertEquals(0,r.rejected)
        assertEquals("2400",r.sessions.single().observations.last().value)
    }
    @Test fun rejectionReasonNeverPromotesPartialObservation(){
        val cases=listOf(
            observed.replace("582 EVENT TX_OK\n","") to AutocomFieldJournalReview.Rejection.MISSING_TX_CONFIRMATION,
            observed.substringBefore("746 END") to AutocomFieldJournalReview.Rejection.INCOMPLETE,
            observed.replace("625 RX","3000 RX").replace("746 END","3100 END") to AutocomFieldJournalReview.Rejection.RESPONSE_TIMEOUT,
            observed.replace("625 RX 2A 33 32 30 31 0D","625 RX FF") to AutocomFieldJournalReview.Rejection.MALFORMED_RESPONSE,
            observed.replace("582 EVENT TX_OK","582 EVENT TX_OK\n583 EVENT TX_OK") to AutocomFieldJournalReview.Rejection.DUPLICATE_EVENT,
            observed.replace("625 RX","400 RX") to AutocomFieldJournalReview.Rejection.OUT_OF_ORDER,
            observed.replace("746 END SPP_CONNECTED","746 END CANCELLED") to AutocomFieldJournalReview.Rejection.CANCELLED,
            observed.replace("746 END SPP_CONNECTED","746 END FAILED") to AutocomFieldJournalReview.Rejection.FAILED,
            observed+"900 EVENT TX_OK\n" to AutocomFieldJournalReview.Rejection.TRAILING_DATA
        )
        for((input,reason) in cases){
            val result=review(input)
            assertFalse(result.limited)
            assertTrue(result.sessions.isEmpty())
            assertEquals(1,result.rejected)
            assertEquals(listOf(AutocomFieldJournalReview.RejectedSession(1,reason)),result.failures)
        }
    }
    @Test fun rejectedSessionOrdinalsAndSuccessfulSessionStaySeparate(){
        val second=observed.substringAfter("--- SESSION ").replace("00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002")
        val result=review(observed.substringBefore("625 RX")+"--- SESSION "+second)
        assertEquals(1,result.sessions.size)
        assertEquals(listOf(AutocomFieldJournalReview.RejectedSession(1,AutocomFieldJournalReview.Rejection.INCOMPLETE)),result.failures)
    }
    @Test fun j1939AndLegacyTruckLogsNeverBecomeMetadataEvidence(){
        for(mode in listOf("j1939bench","j1939pilot","truck")){
            val result=review(observed.replace("MODE=identity","MODE=$mode"))
            assertFalse(result.limited)
            assertEquals(1,result.skipped)
            assertEquals(0,result.rejected)
            assertTrue(result.sessions.isEmpty())
        }
        val unknown=review(observed.replace("MODE=identity","MODE=j1939unknown"))
        assertEquals(AutocomFieldJournalReview.Rejection.INVALID_START,unknown.failures.single().reason)
        assertTrue(unknown.sessions.isEmpty())
    }
    @Test fun overlongLineRejectsWholeImport(){
        val r=review(observed+"A".repeat(16385))
        assertTrue(r.limited)
        assertTrue(r.sessions.isEmpty())
    }
}
