package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniCaptureWindowTest {
    private val raw=MiniCanEnvelope.encode(MiniCanFragments.sample).joinToString(""){String.format("%02X",it.toInt() and 255)}
    @Test fun completeWindow() {
        assertEquals(AutocomRecordedOutcome.DECODED,MiniCaptureWindow.review("TCWINDOW1 1 0 0 0\n"+raw,"",true).outcome)
    }
    @Test fun allLossFlagsRejected() {
        listOf("1 1 0 0","1 0 1 0","1 0 0 1","2 0 0 0").forEach {
            assertEquals(AutocomRecordedOutcome.REJECTED,MiniCaptureWindow.review("TCWINDOW1 "+it+"\n"+raw,"",true).outcome)
        }
    }
    @Test fun emptyIsNotCleanEcu() {
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,MiniCaptureWindow.review("TCWINDOW1 0 0 0 0","",true).outcome)
    }
    @Test fun initialSequenceRequired() {
        val x=MiniCanEnvelope.encode(MiniCanFragments.sample.copy(sequence=2)).joinToString(""){String.format("%02X",it.toInt() and 255)}
        assertEquals(AutocomRecordedOutcome.REJECTED,MiniCaptureWindow.review("TCWINDOW1 1 0 0 0\n"+x,"",true).outcome)
    }
}
