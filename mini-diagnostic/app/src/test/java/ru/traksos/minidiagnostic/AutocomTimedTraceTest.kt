package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomTimedTraceTest {
    private val tx="0 TX 2A 32 30 41 0D"
    private val rx="12 RX 2A 43 44 50 2B 0D"
    private fun review(s:String)=AutocomTimedTrace.review(s,BenchCaptureTransport.BLUETOOTH)
    private fun report(body: String) = listOf("Стенд Autocom: SPP подключён", AutocomTimedTrace.PROBE_HEADER, body, AutocomTimedTrace.PROBE_FOOTER).joinToString("\n")
    @Test fun probeReportUsesItsOwnTimeout() {
        val body = tx+"\n2000 RX 2A 43 44 50 2B 0D"
        assertEquals("TIMEOUT",review(body).issue)
        val r = AutocomTimedTrace.reviewProbeReport(report(body))
        assertNull(r.issue)
        assertEquals(2000L,r.observations.single().elapsedMs)
        assertEquals(BenchCaptureTransport.BLUETOOTH,r.transport)
    }
    @Test fun rejectsTruncatedAndAmbiguousProbeReports() {
        assertEquals("TRUNCATED_REPORT",AutocomTimedTrace.reviewProbeReport(report(tx+"\nЗапись ограничена: не все фрагменты включены.")).issue)
        assertEquals("INVALID_REPORT_BOUNDARY",AutocomTimedTrace.reviewProbeReport(report(tx)+"\n"+report(rx)).issue)
        assertEquals("INVALID_REPORT_BOUNDARY",AutocomTimedTrace.reviewProbeReport(AutocomTimedTrace.PROBE_HEADER+"\n"+tx).issue)
        assertEquals("INCOMPLETE_TRACE",AutocomTimedTrace.reviewProbeReport(report(tx)).issue)
    }
    @Test fun fragmentedResponseMeasuresFinalByte() {
        val r=review(tx+"\n12 RX 2A 43 44\n15 RX 50 2B 0D")
        assertNull(r.issue)
        assertEquals(15L,r.observations.single().elapsedMs)
        assertEquals("CDP+",r.observations.single().observation.value)
    }
    @Test fun distinctTransactionsDoNotMix() {
        val r=review(tx+"\n"+rx+"\n20 TX 2A 32 30 31 0D\n25 RX 2A 31 20 31 36 32 32 0D")
        assertNull(r.issue)
        assertEquals(listOf(BenchMetaKey.DEVICE,BenchMetaKey.FIRMWARE),r.observations.map{it.observation.key})
        assertEquals(5L,r.observations.last().elapsedMs)
    }
    @Test fun lateOrUnexpectedDataInvalidatesWholeTrace() {
        val r=review(tx+"\n"+rx+"\n13 RX 2A 43 44 50 2B 0D")
        assertEquals("EXTRA_DATA",r.issue)
        assertTrue(r.observations.isEmpty())
        assertEquals("TIMEOUT",review(tx+"\n1500 RX 2A 43 44 50 2B 0D").issue)
    }
    @Test fun incompleteAndOverlapAreNotAccepted() {
        assertEquals("INCOMPLETE_TRACE",review(tx+"\n12 RX 2A 43").issue)
        assertEquals("OVERLAP",review(tx+"\n1 TX 2A 32 30 31 0D").issue)
        assertEquals("UNSOLICITED",review(rx).issue)
    }
    @Test fun unrecognizedTxAndBadTimeRejected() {
        assertEquals("UNRECOGNIZED_TX",review("0 TX 01 02 0D").issue)
        assertEquals("TIME_ORDER_OR_LIMIT",review("10 TX 2A 32 30 41 0D\n1 RX 2A 43").issue)
        assertEquals("INVALID_HEX",review(tx+"\n1 RX ZZ").issue)
        assertEquals("UNKNOWN_TRANSPORT",AutocomTimedTrace.review(tx,BenchCaptureTransport.UNKNOWN).issue)
    }
}
