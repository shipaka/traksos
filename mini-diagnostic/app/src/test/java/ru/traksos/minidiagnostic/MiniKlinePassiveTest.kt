package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniKlinePassiveTest {
    @Test fun splitAndConcatenatedFrames(){
        val r=MiniKlinePassive.review("KLINE1 2 0 0 0\n0 81F1\n10 105ADC81F1105ADC")
        // 81+F1+10+5A = 1DC, checksum DC.
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any{it.contains("Кадров KWP: 2")})
        assertTrue(r.researchHints.isEmpty())
    }
    @Test fun rejectedWindowsNeverExposePartialDetails(){
        for(input in listOf("KLINE1 1 1 0 0\n0 81F1105ADC","KLINE1 1 0 0 0\n0 81F1105A00",
            "KLINE1 1 0 0 0\n0 81F1105A","KLINE1 2 0 0 0\n2 81F1\n1 105ADC"))
            assertEquals(AutocomRecordedOutcome.REJECTED,MiniKlinePassive.review(input).outcome)
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,MiniKlinePassive.review("KLINE1 0 0 0 0").outcome)
    }
}
