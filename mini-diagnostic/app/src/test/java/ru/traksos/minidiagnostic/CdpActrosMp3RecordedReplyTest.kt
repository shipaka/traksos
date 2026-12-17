package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpActrosMp3RecordedReplyTest {
    @Test fun syntheticMrPreservesEightCodesIncludingLeadingZeroes() {
        val reply = CdpActrosMp3RecordedReply.parse(
            "A8 *34 225 1 9 0 1 2 4 0 1 3 6 0 1 4 8 0 1 5 10 0 1 6 12 0 1 7 14 0 1 8 16 0 1")
        assertNotNull(reply)
        assertEquals("MR (A8)", reply!!.block)
        assertEquals(listOf("0109", "0204", "0306", "0408", "0510", "0612", "0714", "0816"), reply.codes)
    }

    @Test fun exactBrakeReplyAndUnknownShapes() {
        assertEquals(listOf("1122"), CdpActrosMp3RecordedReply.parse("A4 *6 225 11 22 17 0")!!.codes)
        for (input in listOf(
            "BA *6 225 11 22 17 0", "A8 *6 225 11 22 17 0",
            "A4 *6 224 11 22 17 0", "A4 *6 225 43 40 66",
            "A4 *6 225 43 40 256 0", "A4 *6 225 100 40 66 0",
            "A4 *6 225 00 00 66 0", "A4 *6 225 11 22 17 0\nA4 *6 225 11 22 17 0"
        )) assertNull(input, CdpActrosMp3RecordedReply.parse(input))
    }

    @Test fun dispatchOnlyThroughTruckRecordedReader() {
        val format = AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII
        val line = "A4 *6 225 11 22 17 0"
        val answer = AutocomRecordedRouter.review(VehicleKind.TRUCK, AutocomRecordedRoute.TRUCK_PORT, format, line)
        assertEquals(AutocomRecordedOutcome.DECODED, answer.outcome)
        assertTrue(answer.details.any { it.contains("1122") })
        assertEquals(AutocomRecordedOutcome.REJECTED, AutocomRecordedRouter.review(
            VehicleKind.TRAILER, AutocomRecordedRoute.TRAILER_FRONT, format, line).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED, AutocomRecordedRouter.review(
            VehicleKind.TRUCK, AutocomRecordedRoute.TRUCK_UNKNOWN, format, line).outcome)
    }
}
