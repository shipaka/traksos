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

class AutocomBenchComparisonTest {
    private val clean = "TX *20A\nRX *CDP+\nTX *200\nRX *1 100251\nTX *201\nRX *1 1622"
    private fun compare(a: String, b: String) = AutocomBenchComparison.compare(
        AutocomBenchCapture.review(a, BenchCaptureTransport.USB),
        AutocomBenchCapture.review(b, BenchCaptureTransport.BLUETOOTH))
    @Test fun matchingMetadataIsOnlyAnObservation() {
        assertEquals(BenchComparisonOutcome.MATCHING_OBSERVATIONS, compare(clean,clean).outcome)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun differencesAndDuplicateConflictsAreDetected() {
        assertEquals(BenchComparisonOutcome.CONFLICT,compare(clean,clean.replace("1622","1623")).outcome)
        assertEquals(BenchComparisonOutcome.CONFLICT,compare(clean,clean+"\nTX *200\nRX *1 9").outcome)
        assertEquals(BenchComparisonOutcome.CONFLICT,compare(clean,clean.replace("*1 1622","*0 1622")).outcome)
    }
    @Test fun missingOrUnmatchedDataCannotPass() {
        assertEquals(BenchComparisonOutcome.INCOMPLETE,compare(clean,"TX *20A\nRX *CDP+").outcome)
        assertEquals(BenchComparisonOutcome.INCOMPLETE,compare(clean,clean+"\nRX *1 1").outcome)
        assertEquals(BenchComparisonOutcome.INCOMPLETE,compare(clean,clean+"\nbroken").outcome)
        assertEquals(BenchComparisonOutcome.INCOMPLETE,compare(clean,"X".repeat(8193)).outcome)
    }
    @Test fun unknownTransportCannotPass() {
        val r=AutocomBenchComparison.compare(AutocomBenchCapture.review(clean,BenchCaptureTransport.UNKNOWN),
            AutocomBenchCapture.review(clean,BenchCaptureTransport.BLUETOOTH))
        assertEquals(BenchComparisonOutcome.INCOMPLETE,r.outcome)
    }
    @Test fun voltageDifferencesDoNotIdentifyTheAdapter() {
        assertEquals(BenchComparisonOutcome.MATCHING_OBSERVATIONS,
            compare(clean+"\nTX *203\nRX *0 1362",clean+"\nTX *203\nRX *1 1366").outcome)
    }
}
