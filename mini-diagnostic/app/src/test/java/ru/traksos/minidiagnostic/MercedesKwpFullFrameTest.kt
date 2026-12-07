package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesKwpFullFrameTest {
    // Synthetic frames for decoder tests only, not a physical ECU address profile.
    private fun frame(target:Int, source:Int, data:List<Int>):String {
        val raw=listOf(0x80 or data.size,target,source)+data
        return (raw+(raw.sum() and 255)).joinToString(" "){MercedesKwpDtcDecoder.hex(it)}
    }
    private val request=frame(0x11,0xF1,listOf(0x18,2,0,0))
    private val response=frame(0xF1,0x11,listOf(0x58,1,0x20,0x05,0x20))
    @Test fun matchingPhysicalFrames(){
        val r=MercedesKwpDtcDecoder.decodeFrames(request,response,"F1","11") as MercedesKwpDtcResult.Records
        assertEquals(listOf(MercedesKwpDtc(0x2005,0x20)),r.codes)
    }
    @Test fun mismatchedAddress(){
        assertTrue(MercedesKwpDtcDecoder.decodeFrames(request,response,"F1","12") is MercedesKwpDtcResult.Invalid)
    }
    @Test fun checksumRejected(){
        val bad=response.dropLast(2)+"00"
        assertTrue(MercedesKwpDtcDecoder.decodeFrames(request,bad,"F1","11") is MercedesKwpDtcResult.Invalid)
    }
    @Test fun negativeFrame(){
        val negative=frame(0xF1,0x11,listOf(0x7F,0x18,0x78))
        assertEquals(MercedesKwpDtcResult.Negative(0x78),MercedesKwpDtcDecoder.decodeFrames(request,negative,"F1","11"))
    }
}
