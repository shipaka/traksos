package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomPrivateBenchTraceTest {
    @Test fun compatibleWithTimedReader(){
        val t=AutocomPrivateBenchTrace(100)
        t.record(100,"TX","*20A\r".toByteArray())
        t.record(115,"RX","*CDP+\r".toByteArray())
        val r=AutocomTimedTrace.reviewProbeReport(t.render())
        assertNull(r.issue)
        assertEquals(15L,r.observations.single().elapsedMs)
    }
    @Test fun truncatedIsRejected(){
        val t=AutocomPrivateBenchTrace(0)
        t.record(0,"TX","*20A\r".toByteArray())
        t.record(1,"RX",ByteArray(66))
        assertEquals("TRUNCATED_REPORT",AutocomTimedTrace.reviewProbeReport(t.render()).issue)
    }
}
