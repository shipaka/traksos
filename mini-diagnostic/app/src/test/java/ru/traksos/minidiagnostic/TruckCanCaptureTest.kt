package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckCanCaptureTest {
    private val directed=listOf(
        "0 1CECF900 10 0A 00 02 02 CB FE 00",
        "1 1CEC00F9 11 02 01 FF FF CB FE 00",
        "2 1CEBF900 01 00 FF 64 00 01 01 6E",
        "3 1CEBF900 02 00 00 01 FF FF FF FF",
        "4 1CEC00F9 13 0A 00 02 FF CB FE 00")
    @Test fun directedInventoryAgreesWithFaultReview(){
        val text=(directed+"5 18EEFF00 01 00 60 24 11 05 08 91").joinToString("\n")
        val review=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,text)
        val inventory=TruckJ1939Inventory.review(text)
        assertEquals(TruckReviewOutcome.RECORDS,review.outcome)
        assertEquals(2,review.unknownCount)
        assertEquals(AutocomRecordedOutcome.DECODED,inventory.outcome)
        assertTrue(inventory.details.any{it.contains("DM2: 1")})
    }
    @Test fun missingAckIsIncompleteInBothViews(){
        val text=directed.dropLast(1).joinToString("\n")
        assertEquals(TruckReviewOutcome.PARTIAL,TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,text).outcome)
        val inventory=TruckJ1939Inventory.review(text)
        assertEquals(AutocomRecordedOutcome.PARTIAL,inventory.outcome)
        assertTrue(inventory.details.any{it.contains("неполных: 1")})
        assertTrue(inventory.details.any{it.contains("DM2: 0")})
    }
    @Test fun malformedCaptureRejectedConsistently(){
        listOf("", "0 38FECA03 FF", "0 18FECA03 ZZ", "2 18FECA03 FF\n1 18FECA03 FF",
            List(513){"0 18FECA03 FF"}.joinToString("\n"),"A".repeat(16385)).forEach{
            assertEquals(TruckReviewOutcome.INVALID,TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,it).outcome)
            assertEquals(AutocomRecordedOutcome.REJECTED,TruckJ1939Inventory.review(it).outcome)
        }
    }
    @Test fun normalizedCapturePreservesFramesAndEqualTimestamps(){
        val input="0 18f00403  ff\n\n0 18f00404 01"
        val review=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,review.outcome)
        assertEquals("0 18F00403 FF\n0 18F00404 01",review.rawCapture)
    }
}
