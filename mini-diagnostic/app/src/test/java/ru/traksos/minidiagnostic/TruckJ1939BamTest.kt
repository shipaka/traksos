package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckJ1939BamTest {
    private fun bytes(vararg v:Int)=v.map { it.toByte() }.toByteArray()
    private fun cm(s:Int)=0x18ECFF00 or s
    private fun dt(s:Int)=0x18EBFF00 or s
    private fun announce(pgn:Int=65226)=bytes(32,10,0,2,255,pgn and 255,(pgn ushr 8) and 255,0)
    private fun first()=bytes(1,0,255,157,0,3,1,251)
    private fun second()=bytes(2,6,11,50,255,255,255,255)
    private fun TruckJ1939Bam.inp(id:Int,b:ByteArray,t:Long)=accept(id,true,true,b,t)
    @Test fun interleavedSourcesRemainIndependent() {
        val r=TruckJ1939Bam()
        assertTrue(r.inp(cm(1),announce(),0).isEmpty())
        assertTrue(r.inp(cm(2),announce(65227),10).isEmpty())
        assertTrue(r.inp(dt(1),first(),50).isEmpty())
        assertTrue(r.inp(dt(2),first(),60).isEmpty())
        val a=r.inp(dt(1),second(),100).single() as TruckCaptureEvent.Complete
        val b=r.inp(dt(2),second(),110).single() as TruckCaptureEvent.Complete
        assertEquals(1,a.report.sourceAddress)
        assertEquals(2,b.report.sourceAddress)
        assertEquals(TruckDmKind.ACTIVE,a.report.kind)
        assertEquals(TruckDmKind.PREVIOUS,b.report.kind)
        assertEquals(listOf(157,1787),a.report.codes.map { it.spn })
        assertEquals("BAM",a.transport)
        assertTrue(r.finish().isEmpty())
    }
    @Test fun missingOrDuplicatePacketsNeverProduceSuccess() {
        val r=TruckJ1939Bam()
        r.inp(cm(1),announce(),0)
        assertEquals("SEQUENCE_OR_LENGTH",(r.inp(dt(1),second(),50).single() as TruckCaptureEvent.Incomplete).reason)
        assertTrue(r.inp(dt(1),first(),100).isEmpty())
        r.inp(cm(1),announce(),150)
        r.inp(dt(1),first(),200)
        assertEquals("SEQUENCE_OR_LENGTH",(r.inp(dt(1),first(),250).single() as TruckCaptureEvent.Incomplete).reason)
        assertTrue(r.inp(dt(1),second(),300).isEmpty())
    }
    @Test fun timeoutAndEndOfCaptureAreNotZeroFaults() {
        val r=TruckJ1939Bam()
        r.inp(cm(1),announce(),0)
        assertTrue(r.advance(750).isEmpty())
        assertEquals("TIMEOUT",(r.advance(751).single() as TruckCaptureEvent.Incomplete).reason)
        assertTrue(r.inp(dt(1),first(),800).isEmpty())
        r.inp(cm(1),announce(),900)
        assertEquals("END_OF_CAPTURE",(r.finish().single() as TruckCaptureEvent.Incomplete).reason)
        assertTrue(r.finish().isEmpty())
        assertTrue(r.inp(cm(1),announce(),0).isEmpty())
    }
    @Test fun malformedAnnouncementAndPaddingAreRejected() {
        val r=TruckJ1939Bam()
        assertEquals("INVALID_ANNOUNCEMENT",(r.inp(cm(1),announce().also { it[3]=3 },0).single() as TruckCaptureEvent.Incomplete).reason)
        r.inp(cm(1),announce(),50)
        r.inp(dt(1),first(),100)
        assertEquals("INVALID_PADDING",(r.inp(dt(1),second().also { it[7]=0 },150).single() as TruckCaptureEvent.Incomplete).reason)
    }
    @Test fun replacementAndDirectFrames() {
        val r=TruckJ1939Bam()
        r.inp(cm(1),announce(),0)
        assertEquals("REPLACED",(r.inp(cm(1),announce(65227),50).single() as TruckCaptureEvent.Incomplete).reason)
        assertTrue(r.accept(dt(1),false,true,first(),100).isEmpty())
        assertTrue(r.accept(dt(1),true,false,first(),110).isEmpty())
        assertTrue(r.inp(0x18EB0201,first(),120).isEmpty())
        val event=r.inp(0x18FECA03,bytes(0,0,0,0,0,0,255,255),150).single() as TruckCaptureEvent.Complete
        assertTrue(event.report.explicitNoCodes)
        assertEquals("SINGLE",event.transport)
        assertEquals(1,r.finish().size)
    }
}
