package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckCanFileAcceptanceTest {
    @Test fun acceptsNormalizedAndClassicCandump(){
        assertTrue(TruckCanCapture.acceptsFile("0 18FECA00 00 FF 64 00 01 02 FF FF"))
        assertTrue(TruckCanCapture.acceptsFile("(1000.000) can0 18FECA00#00FF64000102FFFF"))
    }
    @Test fun malformedOrMixedInputIsRejected(){
        listOf("", "0 18FECA00 BAD","0 18FECA00 00\n0 20000000 01",
            "(1000.000) can0 18FECA00#00FF64000102FFFF\n(1000.001) can1 18FECA00#00FF64000102FFFF",
            "A".repeat(TruckOfflineReview.MAX_INPUT+1)).forEach{
            assertFalse(TruckCanCapture.acceptsFile(it))
        }
    }
    @Test fun validTransportWithoutDiagnosticEvidenceRemainsImportable(){
        assertTrue(TruckCanCapture.acceptsFile("0 18FEF100 00"))
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,
            TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,"0 18FEF100 00").outcome)
    }
}
