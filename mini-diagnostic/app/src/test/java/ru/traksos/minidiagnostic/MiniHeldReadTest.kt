package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MiniHeldReadTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private fun completed(j:AutocomLocalJournal)=
        ByteArrayOutputStream().also{j.exportCompletedTo(it)}.toString("UTF-8")

    @Test fun exportOmitsBothLiveRecordsAndIncludesFinishedOperation() {
        val j=AutocomLocalJournal(folder.newFolder())
        val link=j.begin("link",10L){100L}
        link.event("SPP_CONNECTED")
        val op=j.beginHeld(link,"fieldRead",20L){110L}
        op.event("SPP_REUSED")
        op.event("SPP_CONNECTED")
        op.event("FIELD_NO_DATA")
        op.event("FIELD_CLOSE_OK")
        op.event("SPP_RETAINED")
        assertThrows(IllegalStateException::class.java){j.beginHeld(link,"obdCan",25L){111L}}
        assertThrows(IllegalStateException::class.java){j.clear()}
        assertEquals(2,j.statistics().activeSessions)
        assertTrue(j.readingFiles().isEmpty())
        assertFalse("MODE=" in completed(j))
        assertTrue(j.end(op,"SPP_NO_ECU_DATA"))
        assertFalse(j.end(op,"FAILED"))
        val text=completed(j)
        assertTrue("MODE=fieldRead" in text)
        assertFalse("MODE=link" in text)
        assertEquals(1,j.statistics().activeSessions)
        assertEquals(1,j.statistics().noEcuData)
        assertEquals(1,j.statistics().attempts.size)
        val obd=j.beginHeld(link,"obdCan",30L){120L}
        assertTrue(j.end(obd,"FAILED"))
        assertTrue(j.end(link,"USER_DISCONNECTED"))
        assertEquals(0,j.statistics().unreadable)
        assertThrows(IllegalStateException::class.java){j.beginHeld(link,"fieldRead",45L){135L}}
    }

    @Test fun serviceTerminationDoesNotCloseNewerJournalOrPublishPartialOperation() {
        val j=AutocomLocalJournal(folder.newFolder())
        val link=j.begin("link",1){1}
        val op=j.beginHeld(link,"j1939pilot",2){2}
        assertTrue(j.end(link,"LINK_LOST"))
        assertFalse("MODE=j1939pilot" in completed(j))
        assertThrows(IllegalStateException::class.java){j.begin("link",3){3}}
        assertTrue(j.end(op,"FAILED"))
        val next=j.begin("link",4){4}
        assertFalse(j.end(link,"LINK_LOST"))
        assertThrows(IllegalStateException::class.java){j.beginHeld(link,"fieldRead",5){5}}
        assertThrows(IllegalArgumentException::class.java){j.beginHeld(next,"metadata",6){6}}
        assertTrue(j.end(next,"CANCELLED"))
    }

    @Test fun recordedModesDoNotDisappearFromSafeExports() {
        for(mode in listOf("fieldRead","obdCan")){
            val lines=listOf("START UTC_EPOCH_MS=123 MODE="+mode,"1 EVENT SPP_CONNECTED",
                "4 EVENT FIELD_NO_DATA","5 EVENT FIELD_PROFILE_PRIVATE","6 EVENT FIELD_CLOSE_OK",
                "7 END SPP_NO_ECU_DATA private detail")
            val safe=MiniSafeWireTimeline.render(1,lines)
            assertTrue("FIELD_NO_DATA" in safe && "SPP_NO_ECU_DATA" in safe)
            assertFalse("UNREADABLE" in safe || "private" in safe.lowercase())
        }
        assertNull(AutocomJournalStats.parse(sequenceOf("START UTC_EPOCH_MS=1 MODE=unknown")))
    }

    @Test fun operationFailureAloneIsNeitherLinkLossNorProofOfAnOpenSocket() {
        val a=MiniAdapterKind.AUTOCOM
        for(outcome in listOf(MiniBenchOutcome.SPP_NO_ECU_DATA,MiniBenchOutcome.FAILED)){
            val running=MiniBenchState().select(a).begin()
            val state=running.complete(running.epoch,a,MiniBenchResult(outcome,"No ECU data"))
            fun ui(held:Boolean,health:MiniBluetoothHealth=MiniBluetoothHealth.READY)=
                MiniConnectionStatus.derive(a,health,true,state,false,held,"","",retainedLink=held)
            assertTrue(ui(true).retainedLink)
            assertFalse(ui(false).retainedLink)
            assertFalse(ui(true,MiniBluetoothHealth.OFF).retainedLink)
            assertEquals("ЭБУ: не подключён",ui(true).ecu)
            assertEquals(outcome,state.result?.outcome)
        }
    }
}
