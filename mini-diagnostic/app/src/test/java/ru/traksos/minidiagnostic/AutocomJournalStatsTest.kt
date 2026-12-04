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
}
