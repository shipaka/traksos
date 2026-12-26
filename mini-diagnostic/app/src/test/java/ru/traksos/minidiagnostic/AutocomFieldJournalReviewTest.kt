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
    @Test fun actualUnsentAttemptsAreSkippedButNeverMetadataEvidence(){
        val directory=java.nio.file.Files.createTempDirectory("mini-field-blocked").toFile()
        try {
            val journal=AutocomLocalJournal(directory)
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2018,null)!!
            assertTrue(journal.autoReadBlocked(vehicle,"NO_OEM_READ_PROFILE",null,123){0L})
            assertTrue(journal.trailerBlocked("WABCO TEBS E","ADAPTER_BUSY",124){0L})
            assertTrue(journal.trailerBlocked("Knorr TEBS G1/G2","ADAPTER_BUSY",125){0L})
            assertTrue(journal.recordUnsupportedSelection("MAN","TGX",2013,"ENGINE",126){0L})
            val output=java.io.ByteArrayOutputStream().also{journal.exportTo(it)}.toString("UTF-8")
            val result=review(output)
            assertFalse(result.limited)
            assertEquals(4,result.skipped)
            assertEquals(0,result.rejected)
            assertTrue(result.sessions.isEmpty())
            val mixed=review(output+"--- SESSION "+observed.substringAfter("--- SESSION "))
            assertEquals(4,mixed.skipped)
            assertEquals(1,mixed.sessions.size)
            assertEquals(0,mixed.rejected)
        }finally{directory.deleteRecursively()}
    }

    @Test fun forgedAndIncompleteBlockedSessionsAreRejectedNotSkipped(){
        val prefix="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"+
            "START UTC_EPOCH_MS=123 MODE=addressedblocked\n"
        val end="0 END NOT_ATTEMPTED NO_OEM_READ_PROFILE HD_CLUES=0 Scania / G / 2018 / ALL"
        val cases=listOf(
            prefix,
            prefix+end,
            prefix+end.replace("HD_CLUES=0","HD_CLUES=bad")+"\n",
            prefix+end.replace("NOT_ATTEMPTED","SPP_CONNECTED")+"\n",
            prefix+"0 EVENT SPP_CONNECTED\n"+end+"\n",
            prefix+"0 TX_ATTEMPT 2A 32 30 41 0D\n"+end+"\n",
            prefix+end+"\n1 RX 2A 43 44 50 2B 0D\n",
            prefix+"\n"+end+"\n"
        )
        for(input in cases){
            val result=review(input)
            assertFalse(result.limited)
            assertEquals(0,result.skipped)
            assertEquals(1,result.rejected)
            assertTrue(result.sessions.isEmpty())
        }
        val legitimate=review(prefix+end+"\n")
        assertEquals(1,legitimate.skipped)
        assertEquals(0,legitimate.rejected)
    }

    @Test fun overlongLineRejectsWholeImport(){
        val r=review(observed+"A".repeat(16385))
        assertTrue(r.limited)
        assertTrue(r.sessions.isEmpty())
    }
    private fun sessionCopy(number:Int):String = "--- SESSION "+observed.substringAfter("--- SESSION ")
        .replace("00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-"+number.toString().padStart(12,'0'))

    @Test fun duplicateSessionNeverIncreasesSuccessfulCount(){
        val r=review(observed+sessionCopy(1)+sessionCopy(2)+sessionCopy(1))
        assertFalse(r.limited)
        assertEquals(1,r.sessions.size)
        assertEquals(0,r.skipped)
        assertEquals(listOf(1,2,4),r.failures.map{it.ordinal})
        assertTrue(r.failures.all{it.reason==AutocomFieldJournalReview.Rejection.DUPLICATE_SESSION})
        assertEquals(3,r.rejected)
    }
    @Test fun duplicateWithDifferentModeOrIncompleteDataIsAlsoAmbiguous(){
        val r=review(observed.replace("MODE=identity","MODE=link")+sessionCopy(1).substringBefore("746 END")+sessionCopy(2))
        assertEquals(1,r.sessions.size)
        assertEquals(0,r.skipped)
        assertEquals(listOf(1,2),r.failures.map{it.ordinal})
        assertTrue(r.failures.all{it.reason==AutocomFieldJournalReview.Rejection.DUPLICATE_SESSION})
    }
    @Test fun truncatedTerminalRowIsNotSuccessEvenWhenItLooksComplete(){
        for(tail in listOf("", " Model and firmware obtained; adapter only.", " Model")){
            val r=review(observed.substringBefore("746 END")+"746 END SPP_CONNECTED"+tail)
            assertFalse(r.limited)
            assertTrue(r.sessions.isEmpty())
            assertEquals(AutocomFieldJournalReview.Rejection.INCOMPLETE,r.failures.single().reason)
        }
        assertEquals(1,review(observed.replace("\n","\r\n")).sessions.size)
    }
    @Test fun corruptedUtf8OrEmbeddedControlCannotValidateSession(){
        val prefix=observed.substringBefore("746 END")+"746 END SPP_CONNECTED "
        val bytes=prefix.toByteArray()+byteArrayOf(0xc3.toByte(),0x28,10)+sessionCopy(2).toByteArray()
        val r=AutocomFieldJournalReview.review(bytes.inputStream())
        assertEquals(1,r.sessions.size)
        assertEquals(AutocomFieldJournalReview.Rejection.MALFORMED_TEXT,r.failures.single().reason)
        val control=review(observed.replace("Model and firmware","Model\u0000 and firmware"))
        assertTrue(control.sessions.isEmpty())
        assertEquals(AutocomFieldJournalReview.Rejection.MALFORMED_TEXT,control.failures.single().reason)
    }
    @Test fun overflowClockAndInvalidUuidCannotBecomeEvidence(){
        val r=review(observed.replace("UTC_EPOCH_MS=0","UTC_EPOCH_MS=9223372036854775808"))
        assertEquals(AutocomFieldJournalReview.Rejection.INVALID_START,r.failures.single().reason)
        assertTrue(r.sessions.isEmpty())
        val malformed=review(observed.replace("00000000-0000-0000-0000-000000000001","-".repeat(36)))
        assertTrue(malformed.limited)
        assertTrue(malformed.sessions.isEmpty())
    }
    @Test fun oversizedSessionIsRejectedWithoutLosingAdjacentCapture(){
        val huge="0 EVENT "+"A".repeat(1024)+"\n"
        val r=review(observed.substringBefore("418 EVENT").replace("MODE=identity","MODE=link")+
            huge.repeat(260)+sessionCopy(2))
        assertFalse(r.limited)
        assertEquals(1,r.sessions.size)
        assertEquals(0,r.skipped)
        assertEquals(AutocomFieldJournalReview.Rejection.SESSION_LIMIT,r.failures.single().reason)
    }
    @Test fun malformedBoundaryDiscardsImportInsteadOfJoiningSessions(){
        val r=review(observed+sessionCopy(2).replace(".log ---",".log --"))
        assertTrue(r.limited)
        assertTrue(r.sessions.isEmpty())
    }
}
