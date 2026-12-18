package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpActrosPasteRegressionTest {
    private val pair = "TX 1 *609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF\nRX 2 *6 225 10 17 0 1"
    @Test fun validPairAndControlBytes() {
        assertEquals(listOf("1017"), CdpActrosMp3RecordedReply.parse(pair)?.codes)
        for (ch in listOf('\u0000','\u001b','\u007f','\u00a0')) {
            assertNull(CdpActrosMp3RecordedReply.parse(ch + pair))
            assertNull(CdpActrosMp3RecordedReply.parse(pair + ch))
        }
    }
    @Test fun sharedEnvelopeRejectsWrongSessionContext() {
        for ((from,to) in listOf(
            "_A4_" to "_A5_", "_F2_" to "_F1_", "_A1_" to "_A2_",
            "_87_" to "_86_", "_114_" to "_115_", "_FF" to "_00"
        )) assertNull(CdpActrosMp3RecordedReply.parse(pair.replace(from,to)))
        assertNull(CdpActrosMp3RecordedReply.parse(pair.replace("_A4_","_A8_")))
    }
    @Test fun recordedMrAndBsDoNotShareReplyLength() {
        val records=(1..8).joinToString(" ") { "10 $it 0 1" }
        val mr="TX 1 *609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF\nRX 2 *34 225 $records"
        assertEquals((1..8).map { "100$it" },CdpActrosMp3RecordedReply.parse(mr)?.codes)
        assertNull(CdpActrosMp3RecordedReply.parse(mr.replace("_A8_","_A4_")))
    }
}
