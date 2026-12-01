package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckJ1939CmdtTest {
    private val frames = listOf(
        "0 18ECE500 10 0A 00 02 02 CB FE 00",
        "10 18EC00E5 11 01 01 FF FF CB FE 00",
        "20 18EBE500 01 00 FF 9D 00 03 01 A0",
        "30 18EC00E5 11 01 02 FF FF CB FE 00",
        "40 18EBE500 02 00 04 02 FF FF FF FF",
        "50 18EC00E5 13 0A 00 02 FF CB FE 00"
    )
    private fun review(lines: List<String>) =
        TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,lines.joinToString("\n"))

    @Test fun completeAddressedDm2IsDecodedOnlyAfterAck() {
        val result = review(frames)
        assertEquals(TruckReviewOutcome.RECORDS,result.outcome)
        assertTrue(result.details.any { it.contains("SA 0") && it.contains("PREVIOUS") && it.contains("RTS/CTS") })
        assertTrue(result.details.any { it.contains("SPN 157") })
        assertTrue(result.details.any { it.contains("SPN 160") })
        assertEquals(2,result.unknownCount)
        val missing = review(frames.dropLast(1))
        assertEquals(TruckReviewOutcome.PARTIAL,missing.outcome)
        assertEquals(0,missing.unknownCount)
    }

    @Test fun holdAndResumeBetweenBlocks() {
        val held = frames.take(3) + listOf(
            "25 18EC00E5 11 00 FF FF FF CB FE 00",
            "500 18EC00E5 11 00 FF FF FF CB FE 00",
            "510 18EC00E5 11 01 02 FF FF CB FE 00",
            "520 18EBE500 02 00 04 02 FF FF FF FF",
            "530 18EC00E5 13 0A 00 02 FF CB FE 00")
        assertEquals(TruckReviewOutcome.RECORDS,review(held).outcome)
        val expired = frames.take(3) + listOf(
            "25 18EC00E5 11 00 FF FF FF CB FE 00",
            "1100 18EC00E5 11 01 02 FF FF CB FE 00")
        assertTrue(review(expired).details.any { it.contains("CMDT_CAPTURE_GAP") })
        val dataDuringHold = frames.take(3) + listOf(
            "25 18EC00E5 11 00 FF FF FF CB FE 00",frames[4])
        assertEquals(TruckReviewOutcome.PARTIAL,review(dataDuringHold).outcome)
    }

    @Test fun repeatedPacketsRequireMatchingBytesAndExplicitGrant() {
        val repeat = frames.take(3) + listOf(
            "21 18EC00E5 11 01 01 FF FF CB FE 00",
            "22 18EBE500 01 00 FF 9D 00 03 01 A0") + frames.drop(3)
        val result = review(repeat)
        assertEquals(TruckReviewOutcome.RECORDS,result.outcome)
        assertEquals(2,result.unknownCount)
        val changed = repeat.map { it.replace("22 18EBE500 01 00 FF 9D","22 18EBE500 01 00 FF 9E") }
        val invalid = review(changed)
        assertEquals(TruckReviewOutcome.PARTIAL,invalid.outcome)
        assertTrue(invalid.details.any { it.contains("CMDT_RETRANSMIT_CONFLICT") })
        assertEquals(0,invalid.unknownCount)
        val ungranted = frames.take(3) + "22 18EBE500 01 00 FF 9D 00 03 01 A0"
        assertEquals(TruckReviewOutcome.PARTIAL,review(ungranted).outcome)
    }

    @Test fun noCtsAndIncorrectAckCannotComplete() {
        val missing = review(frames.filterIndexed { i,_ -> i != 1 })
        assertEquals(TruckReviewOutcome.PARTIAL,missing.outcome)
        val wrong = review(frames.dropLast(1) + "50 18EC00E5 13 0B 00 02 FF CB FE 00")
        assertEquals(TruckReviewOutcome.PARTIAL,wrong.outcome)
        assertTrue(wrong.details.any { it.contains("CMDT_INVALID_ACK") })
        assertEquals(0,wrong.unknownCount)
    }

    @Test fun abortAndWrongRecipientCannotBecomeValidReports() {
        val aborted = review(frames.take(3) + "25 18EC00E5 FF 03 FF FF FF CB FE 00")
        assertEquals(TruckReviewOutcome.PARTIAL,aborted.outcome)
        assertTrue(aborted.details.any { it.contains("CMDT_ABORT") })
        val wrongRecipient = review(frames.map { it.replace("18EBE500","18EBE600") })
        assertEquals(TruckReviewOutcome.PARTIAL,wrongRecipient.outcome)
        assertEquals(0,wrongRecipient.unknownCount)
    }
}
