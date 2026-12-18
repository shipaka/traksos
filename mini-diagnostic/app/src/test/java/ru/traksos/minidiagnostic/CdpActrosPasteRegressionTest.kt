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
}
