package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckCandumpImportTest {
    @Test fun classicExtendedFramesReachJ1939Decoder() {
        val input = "(1000.000000) can0 123#01\n" +
            "(1000.020000) can0 18FECA03#00FF9D000301FFFF"
        val converted = TruckCandumpImport.normalize(input)
        assertNull(converted.issue)
        assertEquals(1, converted.skippedStandard)
        assertEquals("20 18FECA03 00 FF 9D 00 03 01 FF FF", converted.normalized)
        val r = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE, input)
        assertEquals(TruckReviewOutcome.RECORDS, r.outcome)
        assertTrue(r.details.any { it.contains("SPN 157") && it.contains("FMI 3") })
        assertTrue(r.details.any { it.contains("SA 3") })
    }

    @Test fun refusesMixedBusesFdRemoteAndReversedTime() {
        val frame = "(1.000) can0 18FECA03#00FF9D000301FFFF"
        val invalid = listOf(
            frame + "\n(1.001) can1 18FECA03#00FF9D000301FFFF",
            "(1.000) can0 18FECA03##100FF9D000301FFFF",
            "(1.000) can0 18FECA03#R8",
            frame + "\n(0.999) can0 18FECA03#00FF9D000301FFFF",
            "(1.000) can0 38FECA03#00FF9D000301FFFF",
            "(1.000) can0 18FECA03#123"
        )
        invalid.forEach { assertNotNull(TruckCandumpImport.normalize(it).issue) }
    }

    @Test fun doesNotTreatUnrelatedTrafficAsCleanEngine() {
        val r = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,
            "(1.000) can0 18F00403#0000000000000000")
        assertEquals(TruckReviewOutcome.NO_OBSERVATION, r.outcome)
        assertNotNull(TruckCandumpImport.normalize("(1.000) can0 123#01").issue)
    }

    @Test fun missingBamFragmentsRemainPartial() {
        val r = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,
            "(1.000) can0 18ECFF03#200A0002FFCAFE00\n" +
            "(1.050) can0 18EBFF03#0100FF9D000301AA")
        assertEquals(TruckReviewOutcome.PARTIAL, r.outcome)
    }
}
