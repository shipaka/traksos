package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSppInboxTest {
    private val reader=MiniSppInbox()

    private fun exchange(t:MiniSppInbox.Turn,cmd:String,reply:String):String {
        t.beforeWrite(cmd=="*203")
        val data=(reply+"\r").toByteArray()
        for(b in data)assertTrue(reader.receive(byteArrayOf(b),1))
        val out=ByteArray(t.available())
        assertEquals(out.size,t.read(out))
        val value=String(out,Charsets.US_ASCII).removeSuffix("\r")
        t.response(cmd,value)
        return value
    }

    @Test fun isuzuNegativeRepliesKeepOneReceiverWithoutAutomaticRepeats() {
        for(p in listOf(CdpBtBenchProfile.ISUZU_N_ENGINE,CdpBtBenchProfile.ISUZU_F_ENGINE)) {
            val t=requireNotNull(reader.begin())
            assertNull(reader.begin())
            val tx=mutableListOf<String>()
            val events=mutableListOf<String>()
            val result=CdpFieldRead.run(p,true,{cmd,_->
                tx.add(cmd)
                exchange(t,cmd,when(cmd){
                    "*203" -> "*0 2491"
                    "*20A" -> "*CDP+"
                    "*200" -> "*123456"
                    "*201" -> "*3201"
                    "*60b" -> "*128"
                    "*60bc" -> "*121"
                    p.opening -> "*255"
                    "*607" -> "*1"
                    else -> error("unexpected TX")
                })
            },{events.add(it)})
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,result.outcome)
            assertFalse(result.blocks.any{it.listRead})
            assertTrue("FIELD_CLOSE_OK" in events)
            assertTrue(t.finish(!result.transportIssue))
            assertEquals(14,tx.size)
            assertEquals(listOf(p.opening,"*607","*203"),tx.takeLast(3))
            assertThrows(IllegalStateException::class.java){t.beforeWrite(false)}
            assertFalse(t.finish(true))
        }
    }

    @Test fun rejectedJ1939CanReturnAfterTypedCloseOnly() {
        val t=requireNotNull(reader.begin())
        exchange(t,"*65B_6E_500","*!")
        exchange(t,"*607","*1")
        t.networkComplete(true)
        assertTrue(t.finish(true))
        val next=requireNotNull(reader.begin())
        exchange(next,"*607","*1")
        next.networkComplete(false)
        assertFalse(next.finish(true))
        assertNull(reader.begin())
    }

    @Test fun tk4MayNeedTwoStatusChecks() {
        val t=requireNotNull(reader.begin())
        exchange(t,"*607","*1")
        exchange(t,"*203","*1 2492")
        exchange(t,"*203","*0 2495")
        assertTrue(t.finish(true))
        val again=requireNotNull(reader.begin())
        exchange(again,"*203","*0 2495")
        assertFalse(again.finish(true))
    }

    @Test fun outstandingBytesOverflowAndCancellationFenceOldWorkers() {
        val t=requireNotNull(reader.begin())
        exchange(t,"*607","*1")
        exchange(t,"*203","*0 2495")
        reader.receive(byteArrayOf(42),1)
        assertThrows(IllegalStateException::class.java){t.beforeWrite(false)}
        assertFalse(t.finish(true))
        assertNull(reader.begin())
        val other=MiniSppInbox()
        val u=requireNotNull(other.begin())
        u.beforeWrite(false)
        assertThrows(IllegalStateException::class.java){other.receive(ByteArray(16385),16385)}
        assertFalse(u.current())
        val third=MiniSppInbox()
        val v=requireNotNull(third.begin())
        third.stop()
        assertFalse(v.current())
        assertThrows(IllegalStateException::class.java){v.available()}
        assertNull(third.begin())
    }

    @Test fun unsolicitedIdleDataCannotBecomeAResponse() {
        assertFalse(reader.receive(byteArrayOf(1),1))
        assertNull(reader.begin())
        val other=MiniSppInbox()
        val t=requireNotNull(other.begin())
        assertThrows(IllegalStateException::class.java){other.receive(byteArrayOf(1),1)}
        assertFalse(t.current())
    }

    @Test fun brokenTransportWinsOverFinalAck() {
        val t=requireNotNull(reader.begin())
        exchange(t,"*607","*1")
        exchange(t,"*203","*0 2495")
        assertFalse(t.finish(false))
        assertNull(reader.begin())
    }

    @Test fun wrapAroundDoesNotMixChunks() {
        val t=requireNotNull(reader.begin())
        t.beforeWrite(false)
        val a=ByteArray(14000){it.toByte()}
        val b=ByteArray(7000){(it*3).toByte()}
        assertTrue(reader.receive(a,a.size))
        assertEquals(8000,t.read(ByteArray(8000)))
        assertTrue(reader.receive(b,b.size))
        val out=ByteArray(13002)
        assertEquals(13000,t.read(out,1,13000))
        assertArrayEquals(a.copyOfRange(8000,a.size)+b,out.copyOfRange(1,13001))
        assertEquals(0,t.available())
    }

    @Test fun noWriteCompletedOperationCanReturnExplicitly() {
        val first=requireNotNull(reader.begin())
        assertTrue(first.finish(transportOk=true,allowUnsent=true))
        val next=requireNotNull(reader.begin())
        assertThrows(IllegalStateException::class.java){first.beforeWrite(false)}
        assertTrue(next.current())
    }

    @Test fun defaultCompletionStillRequiresEvidence() {
        val t=requireNotNull(reader.begin())
        assertFalse(t.finish(true))
        assertNull(reader.begin())
    }

    @Test fun cancellationBeforeWriteAtomicallyReturnsTurn() {
        val cancelled=requireNotNull(reader.begin())
        assertTrue(cancelled.releaseUnsent())
        val next=requireNotNull(reader.begin())
        assertThrows(IllegalStateException::class.java){cancelled.beforeWrite(false)}
        assertFalse(cancelled.releaseUnsent())
        assertTrue(next.current())
    }

    @Test fun attemptedWriteCannotBecomeUnsentEvenWithoutReply() {
        val t=requireNotNull(reader.begin())
        t.beforeWrite(false)
        assertFalse(t.releaseUnsent())
        assertFalse(t.finish(transportOk=true,allowUnsent=true))
        assertNull(reader.begin())
    }

    @Test fun physicalFailureStillBlocksUnsentReturn() {
        val t=requireNotNull(reader.begin())
        assertFalse(t.finish(transportOk=false,allowUnsent=true))
        assertNull(reader.begin())
    }

    @Test fun lateIdleBytesCannotBecomeNextOperationResponse() {
        val t=requireNotNull(reader.begin())
        assertTrue(t.releaseUnsent())
        assertFalse(reader.receive(byteArrayOf(1),1))
        assertNull(reader.begin())
    }

    @Test fun explicitNoWriteOptionDoesNotWeakenExistingCloseCheck() {
        val t=requireNotNull(reader.begin())
        exchange(t,"*607","*1")
        assertFalse(t.finish(transportOk=true,allowUnsent=true))
        assertNull(reader.begin())
    }

    @Test fun quarantinedTurnCannotBeReleasedAsUnsent() {
        val parked=requireNotNull(reader.begin(j1939=true))
        parked.beforeWrite(false)
        parked.parkNetwork()
        assertTrue(parked.finish(true))
        assertNull(reader.begin())
        val recovering=requireNotNull(reader.begin(j1939=true))
        assertTrue(recovering.needsSync)
        assertFalse(recovering.releaseUnsent())
        assertFalse(recovering.finish(transportOk=true,allowUnsent=true))
        assertNull(reader.begin())
    }

    @Test fun explicitNoWriteReturnCannotPromoteQuarantine() {
        val parked=requireNotNull(reader.begin(j1939=true))
        parked.beforeWrite(false)
        parked.parkNetwork()
        assertTrue(parked.finish(true,allowUnsent=true))
        assertNull(reader.begin())
        assertFalse(reader.receive(byteArrayOf(1),1))
        assertTrue(requireNotNull(reader.begin(j1939=true)).needsSync)
    }

    @Test fun pendingRecoveryIsObservableWithoutBorrowingOrWriting() {
        assertFalse(reader.awaitingSync())
        val first=requireNotNull(reader.begin(j1939=true))
        first.beforeWrite(false)
        first.parkNetwork()
        assertTrue(first.finish(true))
        assertTrue(reader.awaitingSync())
        assertNull(reader.begin())
        assertTrue(reader.awaitingSync())
        reader.stop()
        assertFalse(reader.awaitingSync())
    }

    @Test fun guardedRetryRejectsDiagnosticsUntilAllThreeRepliesMatch() {
        val turn=requireNotNull(reader.begin(j1939=true))
        turn.beforeWrite(false)
        turn.parkNetwork()
        assertTrue(turn.finish(true))
        val retry=requireNotNull(reader.begin(j1939=true))
        fun blocked() {
            assertThrows(IllegalStateException::class.java){retry.beforeWrite(false)}
        }
        blocked()
        assertThrows(IllegalStateException::class.java){retry.beforeWrite(false,close=true)}
        retry.beforeWrite(true)
        blocked()
        retry.response("*203","*0 2278")
        blocked()
        retry.beforeWrite(false,close=true)
        retry.response("*607","*1")
        blocked()
        retry.beforeWrite(true)
        retry.response("*203","*0 2278")
        blocked()
        retry.synchronizedNetwork()
        retry.beforeWrite(false)
        assertFalse(reader.awaitingSync())
    }

    @Test fun staleAckCannotUnlockCloseOrDiagnosticRequest(){
        val turn=requireNotNull(reader.begin(j1939=true))
        turn.beforeWrite(false)
        turn.parkNetwork()
        assertTrue(turn.finish(true))
        val retry=requireNotNull(reader.begin(j1939=true))
        retry.beforeWrite(true)
        retry.response("*203","*1")
        assertThrows(IllegalStateException::class.java){retry.beforeWrite(false,close=true)}
        assertThrows(IllegalStateException::class.java){retry.beforeWrite(false)}
        assertThrows(IllegalStateException::class.java){retry.synchronizedNetwork()}
        retry.parkNetwork()
        assertTrue(retry.finish(true))
        assertTrue(reader.awaitingSync())
    }
}
