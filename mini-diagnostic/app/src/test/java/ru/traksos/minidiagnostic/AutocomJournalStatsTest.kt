package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomJournalStatsTest {
    private fun row(at:Long,body:String,active:Boolean=false,mode:String="link")=
        AutocomJournalStats.parse(("START UTC_EPOCH_MS=$at MODE=$mode\n"+body).trimEnd().lineSequence(),active)!!
    @Test fun actualOpenAndFailureAreDistinct(){
        val rows=listOf(row(1,"146 EVENT SPP_CONNECTED\n149 END SPP_CONNECTED"),
            row(2,"801 EVENT SPP_CONNECTED\n900 END LINK_LOST"),
            row(3,"15000 END FAILED"),
            row(4,"12 END CANCELLED"),
            row(5,"12 EVENT SPP_CONNECTED",true),
            row(6,"1 EVENT SPP_CONNECTED\n5 END SPP_CONNECTED",mode="identity"),
            row(7,""))
        val s=AutocomJournalStats(rows,7,100,0)
        assertEquals(6,s.attempts.size)
        assertEquals(3,s.connected)
        assertEquals(1,s.failed)
        assertEquals(1,s.cancelled)
        assertEquals(1,s.other)
        assertEquals(1,s.drops)
        assertEquals(146L,s.medianConnectMs)
        assertEquals(3L,rows.first().durationMs)
        assertNull(rows[4].durationMs)
        assertTrue(rows[4].active)
        assertTrue(s.csv().contains("146,3,SPP_CONNECTED,false"))
    }
    @Test fun invalidEndDoesNotInventDuration(){
        assertNull(AutocomJournalStats.parse(sequenceOf("START UTC_EPOCH_MS=1 MODE=link","5 EVENT SPP_CONNECTED","3 END FAILED")))
        assertNull(AutocomJournalStats.parse(sequenceOf("START UTC_EPOCH_MS=1 MODE=link","5 EVENT SPP_CONNECTED","6 EVENT SPP_CONNECTED")))
    }
    @Test fun evenMedianAndNoSamples(){
        val a=row(1,"100 EVENT SPP_CONNECTED\n101 END USER_DISCONNECTED")
        val b=row(2,"200 EVENT SPP_CONNECTED\n201 END USER_DISCONNECTED")
        assertEquals(150L,AutocomJournalStats(listOf(a,b),2,0,0).medianConnectMs)
        assertNull(AutocomJournalStats(emptyList(),0,0,0).medianConnectMs)
    }
    @Test fun rejectsClockRegressionAndMalformedTerminal(){
        val header="START UTC_EPOCH_MS=1 MODE=link"
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"10 EVENT SPP_CONNECTED","9 RX FF","20 END LINK_LOST")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"10 EVENT SPP_CONNECTED","20 END invalid")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"garbage","20 END FAILED")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"9223372036854775808 RX FF")))
    }
    @Test fun indexRefreshesActiveSessionAndRemovesDeletedRows(){
        val dir=java.nio.file.Files.createTempDirectory("mini-stats").toFile()
        try{
            val journal=AutocomLocalJournal(dir)
            var clock=0L
            val session=journal.begin("link",1){clock}
            assertEquals(0,journal.statistics().connected)
            clock=30
            session.event("SPP_CONNECTED")
            assertEquals(1,journal.statistics().connected)
            assertTrue(journal.statistics().rows.single().active)
            clock=90
            assertTrue(journal.end(session,"USER_DISCONNECTED"))
            val completed=journal.statistics()
            assertEquals(60L,completed.rows.single().durationMs)
            assertFalse(completed.rows.single().active)
            assertEquals(completed,journal.statistics())
            assertTrue(journal.clear())
            assertEquals(0,journal.statistics().files)
            assertTrue(journal.statistics().rows.isEmpty())
        }finally{dir.deleteRecursively()}
    }
    @Test fun openDoesNotHideMissingEndOrFailedClose(){
        val openedInterrupted=row(1,"10 EVENT SPP_CONNECTED")
        val active=row(2,"15 EVENT SPP_CONNECTED",true)
        val failedClose=row(3,"20 EVENT SPP_CONNECTED\n70 END FAILED SPP_CLOSE_UNCONFIRMED evidence")
        val failedAfterOpen=row(4,"30 EVENT SPP_CONNECTED\n80 END FAILED RX_IO")
        val withoutOpen=row(5,"90 END FAILED SPP_CLOSE_UNCONFIRMED")
        val otherMode=row(6,"5 EVENT SPP_CONNECTED\n60 END FAILED JOURNAL_LIMIT SPP_CLOSE_UNCONFIRMED",mode="mp3snapshot")
        val stats=AutocomJournalStats(listOf(openedInterrupted,active,failedClose,failedAfterOpen,withoutOpen,otherMode),6,0,0)
        assertEquals(4,stats.connected)
        assertEquals(1,stats.failed)
        assertEquals(1,stats.activeSessions)
        assertEquals(1,stats.interrupted)
        assertEquals(3,stats.unconfirmedCloses)
        assertEquals(2,stats.failedAfterOpening)
        assertNull(failedClose.durationMs)
        assertNull(otherMode.durationMs)
        assertEquals(50L,failedAfterOpen.durationMs)
        assertTrue(stats.csv().startsWith("start_utc_ms,mode,connect_ms,connected_duration_ms,outcome,active,close_unconfirmed"))
        assertTrue(stats.csv().contains("3,link,20,,FAILED,false,true"))
        assertFalse(stats.csv().contains("evidence"))
    }

    @Test fun terminalMarkerMustBeExactAndFailed(){
        val ordinary=row(1,"10 EVENT SPP_CONNECTED\n20 END FAILED text SPP_CLOSE_UNCONFIRMED")
        val prefix=row(2,"10 EVENT SPP_CONNECTED\n20 END FAILED SPP_CLOSE_UNCONFIRMED_OTHER")
        val success=row(3,"10 EVENT SPP_CONNECTED\n20 END USER_DISCONNECTED SPP_CLOSE_UNCONFIRMED")
        assertFalse(ordinary.closeUnconfirmed)
        assertFalse(prefix.closeUnconfirmed)
        assertFalse(success.closeUnconfirmed)
        assertEquals(10L,success.durationMs)
    }

    @Test fun blockedRoutesAreNotSuccessfulConnections(){
        val header="START UTC_EPOCH_MS=1 MODE=addressedblocked"
        val rows=listOf(
            "0 END NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE Scania / R",
            "0 END NOT_ATTEMPTED NO_SAFE_ROUTE HD_CLUES=3 Volvo / FH / 2012 / ALL",
            "0 END NOT_ATTEMPTED WABCO_TEBS Не удалось прочитать WABCO TEBS"
        ).map{AutocomJournalStats.parse(sequenceOf(header,it))!!}
        val s=AutocomJournalStats(rows,3,100,0)
        assertEquals(3,s.notAttempted)
        assertEquals(0,s.connected)
        assertEquals(0,s.attempts.size)
        assertFalse(s.csv().contains("Volvo"))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"0 EVENT SPP_CONNECTED")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"0 END SPP_CONNECTED")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"0 END NOT_ATTEMPTED ")))
    }
    @Test fun captureCountsAndLimitNeverExportPayload(){
        val exact=List(4096){"FF"}.joinToString(" ")
        val r=row(1,"1 EVENT SPP_CONNECTED\n2 TX_ATTEMPT 12 34\n3 RX $exact\n4 EVENT RX_CAPTURE_LIMIT\n5 END USER_DISCONNECTED")
        val s=AutocomJournalStats(listOf(r),1,100,0)
        assertEquals(4096L,r.capturedRxBytes)
        assertEquals(2L,r.attemptedTxBytes)
        assertTrue(r.rxLimitReached)
        assertEquals(1,s.rxLimited)
        assertTrue(s.csv().contains("4096,2,true"))
        assertFalse(s.csv().contains("FF FF"))
        assertFalse(s.csv().contains("12 34"))
    }
    @Test fun rejectMalformedLinkRowsButKeepReusedLinkAndSnapshot(){
        val header="START UTC_EPOCH_MS=1 MODE=link"
        val open="1 EVENT SPP_CONNECTED"
        for(bad in listOf("RX Z0","RX 000","RX 00  01","RX 00 ","RX ff",
            "TX_ATTEMPT G0","EVENT invalid","EVENT RX_CAPTURE_LIMIT",
            "RX "+List(4097){"00"}.joinToString(" "))){
            assertNull(bad.take(80),AutocomJournalStats.parse(sequenceOf(header,open,"2 $bad")))
        }
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"1 RX 00")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,"1 END SPP_CONNECTED")))
        assertNull(AutocomJournalStats.parse(sequenceOf(header,open,"2 RX 00","3 EVENT RX_CAPTURE_LIMIT","4 RX 00")))
        val reused=row(1,"1 TX_ATTEMPT AA\n2 RX BB\n3 EVENT J1939_SNAPSHOT_V1 STATUS=OK\n4 END COMPLETE",mode="j1939pilot")
        assertEquals(1L,reused.capturedRxBytes)
        assertEquals(1L,reused.attemptedTxBytes)
        assertNull(reused.openedMs)
        assertTrue(AutocomJournalStats(listOf(row(1,"",true)),1,0,0).csv().contains("ACTIVE,true"))
    }

    @Test fun csvSeparatesInterruptedActiveAndJournalLimitWithoutExportingDetails(){
        val interrupted=row(1,"10 EVENT SPP_CONNECTED")
        val active=row(2,"10 EVENT SPP_CONNECTED",true)
        val limited=row(3,"10 EVENT SPP_CONNECTED\n20 RX AA\n30 EVENT RX_CAPTURE_LIMIT\n40 END FAILED JOURNAL_LIMIT SPP_CLOSE_UNCONFIRMED private-marker")
        val onlyJournalLimit=row(4,"10 EVENT SPP_CONNECTED\n40 END FAILED JOURNAL_LIMIT private-marker")
        val ordinary=row(5,"10 EVENT SPP_CONNECTED\n40 END FAILED text JOURNAL_LIMIT")
        val nearMatch=row(6,"10 EVENT SPP_CONNECTED\n40 END FAILED JOURNAL_LIMIT_OTHER")
        val success=row(7,"10 EVENT SPP_CONNECTED\n40 END USER_DISCONNECTED JOURNAL_LIMIT")
        val stats=AutocomJournalStats(listOf(interrupted,active,limited,onlyJournalLimit,ordinary,nearMatch,success),7,0,0)
        assertEquals(1,stats.interrupted)
        assertEquals(1,stats.activeSessions)
        assertEquals(2,stats.journalLimited)
        assertEquals(1,stats.rxLimited)
        assertEquals(1,stats.unconfirmedCloses)
        assertNull(limited.durationMs)
        assertTrue(interrupted.incomplete)
        assertFalse(active.incomplete)
        assertFalse(limited.incomplete)
        assertFalse(ordinary.journalLimitReached)
        assertFalse(nearMatch.journalLimitReached)
        assertFalse(success.journalLimitReached)
        val csv=stats.csv()
        val lines=csv.trimEnd().lines()
        assertTrue(lines.first().endsWith(",rx_capture_limit,incomplete,journal_limit"))
        assertTrue(lines.all{it.split(',').size==12})
        assertTrue(lines[1].endsWith(",false,true,false"))
        assertTrue(lines[2].endsWith(",false,false,false"))
        assertTrue(lines[3].endsWith(",true,false,true"))
        assertTrue(lines[4].endsWith(",false,false,true"))
        assertFalse(csv.contains("private-marker"))
    }
}
