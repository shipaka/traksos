package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesKwpSessionTest {
    private fun frame(target:Int,source:Int,vararg payload:Int):String{
        val raw=listOf(0x80 or payload.size,target,source)+payload.toList()
        return (raw+(raw.sum() and 255)).joinToString(""){MercedesKwpDtcDecoder.hex(it)}
    }
    private val tx=frame(0x11,0xF1,0x18,2,0,0)
    private val rx=frame(0xF1,0x11,0x58,1,0x20,0x05,0x20)
    private val wait=frame(0xF1,0x11,0x7F,0x18,0x78)
    @Test fun pendingThenFinal(){
        val r=MercedesKwpSession.review("0 TX $tx\n10 RX $wait\n50 RX $rx","F1","11")
        assertFalse(r.invalid)
        assertEquals(1,r.results.size)
        assertEquals(1,r.notes.size)
    }
    @Test fun unsolicitedAndTimeout(){
        for(trace in listOf("0 RX $rx", "0 TX $tx\n6000 RX $rx")) {
            val r=MercedesKwpSession.review(trace,"F1","11")
            assertTrue(r.results.isEmpty())
            assertTrue(r.invalid)
        }
    }
    @Test fun rejectMismatchedAddress(){
        assertTrue(MercedesKwpSession.review("0 TX $tx\n1 RX $rx","F1","12").invalid)
    }
    @Test fun rejectCorruptFrame(){
        assertTrue(MercedesKwpSession.review("0 TX $tx\n1 RX "+rx.dropLast(2)+"00","F1","11").invalid)
    }
    @Test fun overlappingRequests(){
        val r=MercedesKwpSession.review("0 TX $tx\n1 TX $tx\n2 RX $rx","F1","11")
        assertTrue(r.invalid)
        assertTrue(r.results.isEmpty())
    }
    @Test fun incompleteAndLaterAmbiguousRejectAll(){
        for(trace in listOf("0 TX $tx", "0 TX $tx\n1 RX $rx\n2 TX $tx", "0 TX $tx\n1 RX $rx\n2 RX $rx")) {
            val r=MercedesKwpSession.review(trace,"F1","11")
            assertTrue(r.invalid)
            assertTrue(r.results.isEmpty())
        }
    }
}
