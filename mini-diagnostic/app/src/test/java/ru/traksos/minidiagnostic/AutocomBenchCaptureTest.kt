package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class AutocomBenchCaptureTest {
    @Test fun matchedObservedPrefixesArePreserved() {
        val r=AutocomBenchCapture.review("TX *20A\nRX *CDP+\nTX *200\nRX *1 100251\nTX *201\nRX *1 1622\nTX *203\nRX *0 1362",BenchCaptureTransport.USB)
        assertEquals(4,r.observations.size)
        assertEquals("100251",r.observations[1].value)
        assertEquals(1,r.observations[1].prefix)
        assertEquals(0,r.observations.last().prefix)
        assertTrue(r.issues.isEmpty())
    }
    @Test fun orphanAndInterruptedRepliesAreNotMatched() {
        val r=AutocomBenchCapture.review("RX *1 123\nTX *200\nTX *ABC\nRX *1 123\nTX *201\n",BenchCaptureTransport.UNKNOWN)
        assertTrue(r.observations.isEmpty())
        assertEquals(2,r.issues.count { it=="MISSING_REPLY" })
        assertEquals(3,r.ignored)
    }
    @Test fun malformedInputAndBadValuesAreReported() {
        val r=AutocomBenchCapture.review("TX *203\nRX *1 9999\nTX *200\nRX *2 123\nTX *201\ncorrupt\nRX *1 1622",BenchCaptureTransport.BLUETOOTH)
        assertEquals(listOf("VOLTAGE_RANGE","UNEXPECTED_REPLY","INVALID_LINE"),r.issues)
        assertTrue(r.observations.isEmpty())
    }
    @Test fun boundsAndTransportDoNotConferCompatibility() {
        val r=AutocomBenchCapture.review("X".repeat(8193),BenchCaptureTransport.BLUETOOTH)
        assertTrue(r.rejected)
        assertTrue(r.observations.isEmpty())
        assertEquals(BenchCaptureTransport.BLUETOOTH,r.transport)
        assertTrue(AutocomBenchCapture.review(List(129){"TX *200"}.joinToString("\n"),BenchCaptureTransport.USB).rejected)
    }
}
