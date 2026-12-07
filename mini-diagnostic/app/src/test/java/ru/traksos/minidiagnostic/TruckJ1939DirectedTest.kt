package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class TruckJ1939DirectedTest {
    private fun b(vararg x:Int)=ByteArray(x.size){x[it].toByte()}
    private val rts=b(16,10,0,2,2,0xCB,0xFE,0)
    private val cts=b(17,2,1,255,255,0xCB,0xFE,0)
    private val dt1=b(1,0,255,100,0,1,1,110)
    private val dt2=b(2,0,0,1,255,255,255,255)
    private val ack=b(19,10,0,2,255,0xCB,0xFE,0)
    private fun start(r:TruckJ1939Directed){
        assertTrue(r.accept(0x1CECF900,rts,0).isEmpty())
        assertTrue(r.accept(0x1CEC00F9,cts,1).isEmpty())
    }
    @Test fun twoCodesOnlyAfterAck(){
        val r=TruckJ1939Directed();start(r)
        assertTrue(r.accept(0x1CEBF900,dt1,2).isEmpty())
        assertTrue(r.accept(0x1CEBF900,dt2,3).isEmpty())
        val result=r.accept(0x1CEC00F9,ack,4).single() as TruckCaptureEvent.Complete
        assertEquals(TruckDmKind.PREVIOUS,result.report.kind)
        assertEquals(listOf(100,110),result.report.codes.map{it.spn})
        assertEquals(0,result.report.sourceAddress)
        assertTrue(r.finish().isEmpty())
    }
    @Test fun missingAckIsIncomplete(){
        val r=TruckJ1939Directed();start(r)
        r.accept(0x1CEBF900,dt1,2);r.accept(0x1CEBF900,dt2,3)
        assertTrue(r.finish().single() is TruckCaptureEvent.Incomplete)
    }
    @Test fun noCreditRejectsDt(){
        val r=TruckJ1939Directed();r.accept(0x1CECF900,rts,0)
        assertTrue(r.accept(0x1CEBF900,dt1,1).single() is TruckCaptureEvent.Incomplete)
    }
    @Test fun wrongDestinationDoesNotMix(){
        val r=TruckJ1939Directed();start(r)
        assertTrue(r.accept(0x1CEBFA00,dt1,2).isEmpty())
        assertTrue(r.finish().single() is TruckCaptureEvent.Incomplete)
    }
    @Test fun incorrectAckRejects(){
        val r=TruckJ1939Directed();start(r)
        r.accept(0x1CEBF900,dt1,2);r.accept(0x1CEBF900,dt2,3)
        assertTrue(r.accept(0x1CEC00F9,b(19,11,0,2,255,0xCB,0xFE,0),4).single() is TruckCaptureEvent.Incomplete)
    }
    @Test fun abortAndTimeout(){
        val r=TruckJ1939Directed();start(r)
        assertTrue(r.accept(0x1CEC00F9,b(255,1,255,255,255,0xCB,0xFE,0),2).single() is TruckCaptureEvent.Incomplete)
        r.finish();start(r)
        assertTrue(r.accept(0x18F00400,b(0),2002).single() is TruckCaptureEvent.Incomplete)
    }
    @Test fun integratedCaptureDecoder(){
        val text=listOf(
            "0 1CECF900 10 0A 00 02 02 CB FE 00",
            "1 1CEC00F9 11 02 01 FF FF CB FE 00",
            "2 1CEBF900 01 00 FF 64 00 01 01 6E",
            "3 1CEBF900 02 00 00 01 FF FF FF FF",
            "4 1CEC00F9 13 0A 00 02 FF CB FE 00").joinToString("\n")
        val full=AutocomTruckReadCore.decodeCan(text)
        assertEquals(TruckReviewOutcome.RECORDS,full.outcome)
        assertEquals(2,full.unknownCount)
        assertTrue(full.details.any{it.contains("CMDT DA 249")})
        assertEquals(TruckReviewOutcome.PARTIAL,
            AutocomTruckReadCore.decodeCan(text.substringBeforeLast("\n")).outcome)
    }
    private fun grant(count:Int,next:Int)=b(17,count,next,255,255,0xCB,0xFE,0)
    private fun firstBlock(r:TruckJ1939Directed){
        r.accept(0x1CECF900,rts,0)
        r.accept(0x1CEC00F9,grant(1,1),1)
        r.accept(0x1CEBF900,dt1,2)
    }
    @Test fun holdThenResumeAtBlockBoundary(){
        val r=TruckJ1939Directed();firstBlock(r)
        assertTrue(r.accept(0x1CEC00F9,grant(0,255),3).isEmpty())
        assertTrue(r.accept(0x1CEC00F9,grant(1,2),4).isEmpty())
        assertTrue(r.accept(0x1CEBF900,dt2,5).isEmpty())
        val result=r.accept(0x1CEC00F9,ack,6).single() as TruckCaptureEvent.Complete
        assertEquals(listOf(100,110),result.report.codes.map{it.spn})
    }
    @Test fun identicalRetransmissionDoesNotDuplicateCodes(){
        val r=TruckJ1939Directed();firstBlock(r)
        assertTrue(r.accept(0x1CEC00F9,grant(2,1),3).isEmpty())
        assertTrue(r.accept(0x1CEBF900,dt1,4).isEmpty())
        assertTrue(r.accept(0x1CEBF900,dt2,5).isEmpty())
        val result=r.accept(0x1CEC00F9,ack,6).single() as TruckCaptureEvent.Complete
        assertEquals(listOf(100,110),result.report.codes.map{it.spn})
    }
    @Test fun conflictingRetransmissionIsIncomplete(){
        val r=TruckJ1939Directed();firstBlock(r)
        r.accept(0x1CEC00F9,grant(1,1),3)
        val changed=dt1.copyOf().also{it[3]=101.toByte()}
        val result=r.accept(0x1CEBF900,changed,4).single() as TruckCaptureEvent.Incomplete
        assertTrue(result.reason.contains("RETRANSMIT_CONFLICT"))
        assertTrue(r.accept(0x1CEC00F9,ack,5).isEmpty())
    }
    @Test fun repeatedGrantsAreBounded(){
        val r=TruckJ1939Directed();firstBlock(r)
        for(i in 0..1){
            assertTrue(r.accept(0x1CEC00F9,grant(1,1),3L+i*2).isEmpty())
            assertTrue(r.accept(0x1CEBF900,dt1,4L+i*2).isEmpty())
        }
        val result=r.accept(0x1CEC00F9,grant(1,1),7).single() as TruckCaptureEvent.Incomplete
        assertTrue(result.reason.contains("RETRANSMIT_LIMIT"))
    }
    @Test fun dataWithoutGrantDuringHoldIsRejected(){
        val r=TruckJ1939Directed();firstBlock(r)
        r.accept(0x1CEC00F9,grant(0,255),3)
        assertTrue(r.accept(0x1CEBF900,dt2,4).single() is TruckCaptureEvent.Incomplete)
    }
}
