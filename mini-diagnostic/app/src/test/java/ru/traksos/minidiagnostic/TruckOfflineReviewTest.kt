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
}
