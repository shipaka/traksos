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

    private fun exchange(request:String, reply:String) = "TX 10 $request\nRX 20 $reply"

    @Test fun shorterMrListsAndFiveByteFrDoNotShareRecordWidths() {
        val four = "1 2 0 1 3 4 0 1 5 6 0 1 7 8 0 1"
        assertEquals(listOf("0102", "0304", "0506", "0708"),
            CdpActrosMp3RecordedReply.parse(capture("A8","*18 225 $four"))!!.codes)
        assertEquals(listOf("0102", "0304", "0506", "0708", "0910"),
            CdpActrosMp3RecordedReply.parse(capture("A8","*22 225 $four 9 10 0 1"))!!.codes)
        fun fr(reply:String) = capture("02", reply).replace("_114_", "_115_")
        assertEquals(listOf("0123", "4567"),
            CdpActrosMp3RecordedReply.parse(fr("*12 225 1 23 0 1 255 45 67 0 1 255"))!!.codes)
        assertEquals("FR (02)", CdpActrosMp3RecordedReply.parse(fr("*2 225"))!!.block)
        assertNull(CdpActrosMp3RecordedReply.parse(fr("*10 225 1 23 0 1 45 67 0 1")))
        assertNull(CdpActrosMp3RecordedReply.parse(fr("*12 225 1 23 0 1 256 45 67 0 1 255")))
        assertNull(CdpActrosMp3RecordedReply.parse(capture("02", "*2 225")))
        assertEquals("GS (89)", CdpActrosMp3RecordedReply.parse(capture("89", "*2 225"))!!.block)
        assertNull(CdpActrosMp3RecordedReply.parse(capture("89", "*6 225 11 22 17 0")))
    }

    @Test fun countedHexResponsesRetainBlockAndRadix() {
        fun expect(req:String, reply:String, block:String, codes:List<String>) {
            val result = CdpActrosMp3RecordedReply.parse(exchange(req, reply))!!
            assertEquals(block, result.block)
            assertEquals(codes, result.codes)
        }
        expect("*608_84_15_F2_18_02_FF_FF", "*88 0", "INS (15)", emptyList())
        expect("*608_80_91_F2_04_18_02_FF_FF", "*88 2 170 1 37 187 15 37", "Подвеска (91)", listOf("AA01", "BB0F"))
        expect("*608_84_3D_F2_18_02_FF_FF", "*88 2 170 1 37 187 15 37", "FM (3D)", listOf("AA01", "BB0F"))
        expect("*608_84_BA_F2_18_02_FF_FF", "*88 3 170 1 37 187 15 37 173 255 37", "GM (BA)", listOf("AA01", "BB0F", "ADFF"))
        expect("*608_80_40_F2_04_18_02_FF_FF", "*88 1 11 14 37", "EAPU (40)", listOf("0B0E"))
    }

    @Test fun malformedOrCrossProfileCountedRepliesAreRejected() {
        val gm = "*608_84_BA_F2_18_02_FF_FF"
        val eapu = "*608_80_40_F2_04_18_02_FF_FF"
        val ins = "*608_84_15_F2_18_02_FF_FF"
        for ((request, reply) in listOf(
            gm to "*88 0", gm to "*88 3 170 1 37 187 15 37",
            gm to "*88 2 170 1 37 187 15 37 0", gm to "*87 2 170 1 37 187 15 37",
            gm to "*88 2 170 1 37 170 1 37", gm to "*88 2 0 0 37 187 15 37",
            gm to "*88 2 256 1 37 187 15 37", eapu to "*88 1 11 14 256",
            ins to "*2 225", ins.replace("_18_", "_14_") to "*88 0",
            eapu.replace("_04_", "_03_") to "*88 1 11 14 37"
        )) assertNull(CdpActrosMp3RecordedReply.parse(exchange(request, reply)))
    }

    @Test fun pasteAndFileShareAsciiBoundariesBeforeWhitespaceIsTrimmed() {
        val pair = capture("A4","*2 225").replace("TX 10 ", "TX\t10\t").replace("\n","\r\n")
        assertTrue(CdpActrosMp3RecordedReply.parse(pair)!!.codes.isEmpty())
        fun read(text:String) = CdpActrosMp3RecordedReply.readInput(ByteArrayInputStream(text.toByteArray()))
        assertEquals(pair, read(pair))
        for (ch in listOf('\u0000', '\u001b', '\u007f', '\u00a0')) {
            for (invalid in listOf(ch + pair, pair + ch, pair.replace("RX ", "RX$ch "))) {
                assertNull(CdpActrosMp3RecordedReply.parse(invalid))
                assertNull(read(invalid))
            }
        }
    }

    @Test fun exactRequestProfileRejectsWrongSessionFamilyLengthAndPadding() {
        val bs = capture("A4","*6 225 11 22 17 0")
        for ((from,to) in listOf(
            "_A4_" to "_A5_", "_F2_" to "_F1_", "_A1_" to "_A2_",
            "_87_" to "_86_", "_114_" to "_115_", "_FF" to "_00"
        )) assertNull(CdpActrosMp3RecordedReply.parse(bs.replace(from,to)))
        assertNull(CdpActrosMp3RecordedReply.parse(bs.replace("_A4_","_A8_")))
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
