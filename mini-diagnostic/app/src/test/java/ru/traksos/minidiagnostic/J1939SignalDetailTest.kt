package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939SignalDetailTest {
    @Test fun usesBothKeys() {
        val rpm=J1939SignalDetail.describe(61444,"rpm")
        assertTrue(rpm.contains("SPN 190"))
        assertTrue(rpm.contains("4–5"))
        assertTrue(rpm.contains("0.125"))
        assertFalse(J1939SignalDetail.describe(65265,"rpm").contains("SPN"))
    }
    @Test fun switchesAndBias() {
        assertTrue(J1939SignalDetail.describe(65265,"brake_switch").contains("вправо 4, маска 0x3"))
        assertTrue(J1939SignalDetail.describe(65262,"coolant").contains("− 40.0"))
    }
    @Test fun coverage() {
        for (f in MiniJ1939Parameters.signals) {
            assertTrue(f.offset>=0 && f.offset+f.length<=8)
            assertTrue(J1939SignalDetail.describe(f.pgn,f.channel).startsWith("SPN ${f.spn} ·"))
        }
    }
}
