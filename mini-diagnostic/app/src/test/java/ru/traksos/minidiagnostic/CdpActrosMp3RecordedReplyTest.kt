package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import org.junit.Assert.*
import org.junit.Test

class CdpActrosMp3RecordedReplyTest {
    private fun capture(address:String, reply:String) =
        "TX 10 *609_114_3_87_${address}_F2_A1_FF_FF_FF_FF_FF_FF\nRX 20 $reply"

    @Test fun syntheticMrPreservesEightCodesIncludingLeadingZeroes() {
        val reply = CdpActrosMp3RecordedReply.parse(
            capture("A8","*34 225 1 9 0 1 2 4 0 1 3 6 0 1 4 8 0 1 5 10 0 1 6 12 0 1 7 14 0 1 8 16 0 1"))
        assertNotNull(reply)
        assertEquals("MR (A8)", reply!!.block)
        assertEquals(listOf("0109", "0204", "0306", "0408", "0510", "0612", "0714", "0816"), reply.codes)
    }

    @Test fun exactBrakeReplyAndUnknownShapes() {
        assertEquals(listOf("1122"), CdpActrosMp3RecordedReply.parse(capture("A4","*6 225 11 22 17 0"))!!.codes)
        for (input in listOf(
            "BA *6 225 11 22 17 0", "A8 *6 225 11 22 17 0",
            "A4 *6 224 11 22 17 0", "A4 *6 225 43 40 66",
            "A4 *6 225 43 40 256 0", "A4 *6 225 100 40 66 0",
            "A4 *6 225 00 00 66 0", "A4 *6 225 11 22 17 0\nA4 *6 225 11 22 17 0"
        )) assertNull(input, CdpActrosMp3RecordedReply.parse(capture(input.substringBefore(" "),input.substringAfter(" "))))
    }

    @Test fun shortPositiveBrakeReplyDecodesButNoReplyDoesNot() {
        val format = AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII
        val positive = capture("A4","*2 225")
        val parsed = CdpActrosMp3RecordedReply.parse(positive)!!
        assertEquals("БС (A4)", parsed.block)
        assertTrue(parsed.codes.isEmpty())
        fun read(pair:String) = CdpActrosMp3RecordedReply.readInput(ByteArrayInputStream(pair.toByteArray()))
        fun review(pair:String) =
            AutocomRecordedRouter.review(VehicleKind.TRUCK, AutocomRecordedRoute.TRUCK_PORT, format, pair)
        assertEquals(positive, read(positive))
        val decoded = review(positive)
        assertEquals(AutocomRecordedOutcome.DECODED, decoded.outcome)
        assertEquals("БС (A4) · в записанном ответе кодов ошибок нет", decoded.details.first())

        for (invalid in listOf(
            positive.substringBefore("\n"), capture("A4",""), capture("A4","*!"),
            capture("A4","*2 127"), capture("A4","*2 225 0"),
            capture("A4","*6 225"), capture("A8","*2 225"), capture("BA","*2 225")
        )) {
            assertNull(invalid, CdpActrosMp3RecordedReply.parse(invalid))
            assertNull(invalid, read(invalid))
            assertEquals(invalid, AutocomRecordedOutcome.REJECTED, review(invalid).outcome)
        }
    }

    @Test fun localTextAcceptsExactPairAndRejectsBinaryOrOversizedInput() {
        val pair = capture("A4","*6 225 11 22 17 0").replace("\n","\r\n")
        val bom = byteArrayOf(0xEF.toByte(),0xBB.toByte(),0xBF.toByte())
        fun read(bytes:ByteArray) = CdpActrosMp3RecordedReply.readInput(ByteArrayInputStream(bytes))
        assertEquals(pair,read(bom + pair.toByteArray()))
        assertEquals(pair,read(pair.toByteArray()))
        assertNull(read(pair.toByteArray()+byteArrayOf(0)))
        assertNull(read((pair+"\nRX 30 *6 225 11 22 17 0").toByteArray()))
        assertNull(read((" ".repeat(641)+pair).toByteArray()))
    }

    @Test fun actrosImportDoesNotUseTheActiveVehicleOrItsHistory() {
        val format = AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII
        val selected = "Scania · R"
        assertFalse(AutocomRecordedRouter.canSaveToVehicleHistory(format))
        assertEquals("Mercedes Actros MP3 · импорт сохранённой записи",
            AutocomRecordedRouter.captureContextLabel(format,selected))
        assertTrue(AutocomRecordedRouter.canSaveToVehicleHistory(AutocomRecordedFormat.UDS))
        assertEquals(selected,AutocomRecordedRouter.captureContextLabel(AutocomRecordedFormat.UDS,selected))
    }

    @Test fun dispatchOnlyThroughTruckRecordedReader() {
        val format = AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII
        val line = capture("A4","*6 225 11 22 17 0")
        for (invalid in listOf(line.replace("_A1_", "_14_"), line.replace("RX 20", "RX 9"), line.replace("_F2_", "_F1_"), line.substringAfter("\n")))
            assertNull(CdpActrosMp3RecordedReply.parse(invalid))
        val answer = AutocomRecordedRouter.review(VehicleKind.TRUCK, AutocomRecordedRoute.TRUCK_PORT, format, line)
        assertEquals(AutocomRecordedOutcome.DECODED, answer.outcome)
        assertTrue(answer.details.any { it.contains("1122") })
        assertEquals(AutocomRecordedOutcome.REJECTED, AutocomRecordedRouter.review(
            VehicleKind.TRAILER, AutocomRecordedRoute.TRAILER_FRONT, format, line).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED, AutocomRecordedRouter.review(
            VehicleKind.TRUCK, AutocomRecordedRoute.TRUCK_UNKNOWN, format, line).outcome)
    }
}
