package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckOfflineReviewTest {
    @Test fun j1939KeepsSourceAndUnknownRawCodes() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF 9D 00 03 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals("SA 3",r.source)
        assertEquals("00FF9D000301FFFF",r.rawHex)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("SPN 157") })
        assertEquals(TruckReviewOutcome.INVALID,TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00FF9D000301FFFF","255").outcome)
    }
    @Test fun emptyIsDistinctFromMissingOrInvalid() {
        assertEquals(TruckReviewOutcome.EMPTY_OBSERVATION,TruckOfflineReview.decode(TruckOfflineProtocol.DM2,"000000000000","0").outcome)
        assertEquals(TruckReviewOutcome.INVALID,TruckOfflineReview.decode(TruckOfflineProtocol.DM2,"0000","0").outcome)
        assertEquals(TruckReviewOutcome.INVALID,TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"").outcome)
    }
    @Test fun legacyAndUdsAreSeparate() {
        val legacy=TruckOfflineReview.decode(TruckOfflineProtocol.J1587,"80 C2 02 05 23 94")
        assertEquals(TruckReviewOutcome.RECORDS,legacy.outcome)
        assertEquals("MID 128",legacy.source)
        assertEquals(1,legacy.unknownCount)
        val uds=TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"59 02 FF 12 34 56 01")
        assertEquals(TruckReviewOutcome.RECORDS,uds.outcome)
        assertNull(uds.source)
        assertTrue(uds.details.any { it.contains("123456") })
    }
    @Test fun countNegativeAndInvalidRemainDistinct() {
        assertEquals(TruckReviewOutcome.COUNT_ONLY,TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"5901FF010000").outcome)
        assertEquals(TruckReviewOutcome.NEGATIVE,TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"7F1931").outcome)
        assertNull(TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"ZZ").rawHex)
        assertNull(TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"A".repeat(16385)).rawHex)
    }

    @Test fun captureAssemblesBamAndKeepsSource() {
        val input="""0 18ECFF03 20 0A 00 02 FF CA FE 00
50 18EBFF03 01 00 FF 9D 00 03 01 A0
100 18EBFF03 02 00 04 02 FF FF FF FF"""
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(2,r.unknownCount)
        assertTrue(r.details.any { it.contains("SA 3") && it.contains("BAM") })
        assertTrue(r.details.any { it.contains("SPN 157") })
        assertEquals(input,r.rawCapture)
        assertNull(r.rawHex)
    }
    @Test fun truncatedCaptureDoesNotClaimNoCodes() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,
            "0 18ECFF03 20 0A 00 02 FF CA FE 00")
        assertEquals(TruckReviewOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any { it.contains("END_OF_CAPTURE") })
    }
    @Test fun captureDistinguishesScopedEmptyAndNoObservations() {
        val protocol=TruckOfflineProtocol.CAN_CAPTURE
        assertEquals(TruckReviewOutcome.EMPTY_OBSERVATION,
            TruckOfflineReview.decode(protocol,"0 18FECA03 00 00 00 00 00 00 FF FF").outcome)
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,
            TruckOfflineReview.decode(protocol,"0 18F00403 00 00").outcome)
        assertEquals(TruckReviewOutcome.INVALID,
            TruckOfflineReview.decode(protocol,"10 18FECA03 00\n9 18FECA03 00").outcome)
        assertEquals(TruckReviewOutcome.INVALID,
            TruckOfflineReview.decode(protocol,"0 38FECA03 00").outcome)
    }
    @Test fun completeAndIncompleteSourcesStaySeparate() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,
            """0 18FECA03 00 FF 9D 00 03 01 FF FF
1 18ECFF04 20 0A 00 02 FF CA FE 00""")
        assertEquals(TruckReviewOutcome.PARTIAL,r.outcome)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("SA 3") })
        assertTrue(r.details.any { it.contains("SA 4") })
    }
    @Test fun explicitPid192ImportRetainsOriginalFrames() {
        fun hex(values:List<Int>)=(values+((-values.sum()) and 255))
            .joinToString(" ") { "%02X".format(it) }
        val payload=List(9){listOf(it,0x20)}.flatten()
        val first=hex(listOf(128,192,17,194,16,18)+payload.take(14))
        val last=hex(listOf(128,192,6,194,17)+payload.drop(14))
        val input="PID192:\n$first\n$last"
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.J1587,input)
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals("MID 128",r.source)
        assertEquals(9,r.unknownCount)
        assertEquals(input,r.rawCapture)
        assertNull(r.rawHex)
        assertEquals(TruckReviewOutcome.INVALID,
            TruckOfflineReview.decode(TruckOfflineProtocol.J1587,"PID192:\n$first").outcome)
    }
}
