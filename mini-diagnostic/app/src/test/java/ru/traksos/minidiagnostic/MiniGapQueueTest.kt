package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniGapQueueTest {
    private val key=MiniGapKey(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_SIDE,AutocomRecordedFormat.KWP_TRACE,
        MiniCaptureOrigin.AUTOCOM,MiniGapReason.NO_DICTIONARY,"VIE","ABC-001","1","2",MiniGapTokenKind.KWP_SID,"RX D9")
    @Test fun repeatDedupAndClockRollback(){
        val a=MiniGapQueue.add(emptyList(),key,20)!!
        val b=MiniGapQueue.add(a,key,10)!!.single()
        assertEquals(2,b.occurrences);assertEquals(10L,b.firstSeen);assertEquals(20L,b.lastSeen)
    }
    @Test fun noCrossAdapterOrRevisionMerge(){
        val a=MiniGapQueue.add(emptyList(),key,0)!!
        val b=MiniGapQueue.add(a,key.copy(origin=MiniCaptureOrigin.TRAKSOS),1)!!
        assertEquals(3,MiniGapQueue.add(b,key.copy(software="3"),2)!!.size)
    }
    @Test fun capacityNeverEvicts(){
        var rows=emptyList<MiniGapEntry>()
        repeat(MiniGapQueue.LIMIT){rows=MiniGapQueue.add(rows,key.copy(part="P"+it),it.toLong())!!}
        assertNull(MiniGapQueue.add(rows,key,101))
        assertEquals(MiniGapQueue.LIMIT,MiniGapQueue.add(rows,rows.first().key,(MiniGapQueue.LIMIT+1).toLong())!!.size)
    }
    @Test fun invalidRouteTokenAndMissingCode(){
        assertFalse(MiniGapQueue.valid(key.copy(vehicle=VehicleKind.TRUCK)))
        assertFalse(MiniGapQueue.valid(key.copy(token="RX D999")))
        assertFalse(MiniGapQueue.valid(key.copy(format=AutocomRecordedFormat.UNKNOWN)))
        assertFalse(MiniGapQueue.valid(key.copy(reason=MiniGapReason.UNKNOWN_CODE,tokenKind=MiniGapTokenKind.NONE,token="")))
        assertEquals("SPN 001 FMI 2",MiniGapQueue.normalizeToken(MiniGapTokenKind.DTC,"spn 001 fmi 2"))
        assertNull(MiniGapQueue.normalizeToken(MiniGapTokenKind.DTC,"A\nB"))
    }
    @Test fun unknownKwpHintsAreStructured(){
        fun frame(target:Int,source:Int,sid:Int):String {
            val b=listOf(0x81,target,source,sid)
            return (b+(b.sum() and 255)).joinToString(""){String.format("%02X",it)}
        }
        val r=MiniKwpTrace.review("0 TX "+frame(0x10,0xF1,0x99)+"\n1 RX "+frame(0xF1,0x10,0xD9),"F1 10")
        assertEquals(setOf("TX 99","RX D9"),r.researchHints.map{it.token}.toSet())
        assertTrue(r.researchHints.all{it.kind==MiniGapTokenKind.KWP_SID})
    }
}
