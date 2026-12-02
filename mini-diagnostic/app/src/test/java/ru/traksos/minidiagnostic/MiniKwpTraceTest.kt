package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniKwpTraceTest {
    private fun frame(target:Int,source:Int,vararg payload:Int):String {
        val bytes=listOf(0x80+payload.size,target,source)+payload.toList()
        return (bytes+ (bytes.sum() and 255)).joinToString(""){String.format("%02X",it)}
    }
    private val request=frame(0x10,0xF1,0x21,0x01)
    private val response=frame(0xF1,0x10,0x61,0x01,0xAB)
    private fun review(s:String)=MiniKwpTrace.review(s,"F1 10")
    @Test fun fragmentedAndConcatenatedFrames() {
        val r=review("0 TX "+request.take(4)+"\n10 TX "+request.drop(4)+"\n20 RX "+response)
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.first().contains("Кадров: 2"))
        assertTrue(r.details.first().contains("незавершённых: 0"))
        assertTrue(review("0 RX "+response+response).details.first().contains("Кадров: 2"))
    }
    @Test fun corruptionAndWrongAddressRejected() {
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 RX "+response.dropLast(2)+"00").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 RX "+frame(0xF1,0x11,0x61,1)).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 RX "+request).outcome)
    }
    @Test fun partialAndDirectionChangeRejected() {
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 TX "+request.take(4)).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 TX "+request.take(4)+"\n1 RX "+response).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 TX "+request.take(4)+"\n200 TX "+request.drop(4)).outcome)
    }
    @Test fun pendingThenPositive() {
        val n=frame(0xF1,0x10,0x7F,0x21,0x78)
        assertTrue(review("0 TX "+request+"\n1 RX "+n+"\n2 RX "+response).details.first().contains("незавершённых: 0"))
        assertTrue(review("0 RX "+response).details.first().contains("незавершённых: 1"))
    }
    @Test fun separateLengthAndRoute() {
        val raw=listOf(0x80,0xF1,0x10,2,0x61,1)
        val hex=(raw+(raw.sum() and 255)).joinToString(""){String.format("%02X",it)}
        assertEquals(AutocomRecordedOutcome.PARTIAL,review("0 RX "+hex).outcome)
        assertTrue(AutocomRecordedFormat.KWP_TRACE in AutocomRecordedRouter.formats(AutocomRecordedRoute.TRAILER_SIDE))
        assertFalse(AutocomRecordedFormat.KWP_TRACE in AutocomRecordedRouter.formats(AutocomRecordedRoute.TRAILER_FRONT))
    }
}
