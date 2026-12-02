package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class MiniPassiveGattPlanTest {
    private val key=ByteArray(32){it.toByte()}
    private fun packet():ByteArray{
        val raw=MiniBleKline.SAMPLE.toByteArray(Charsets.US_ASCII)
        val body=byteArrayOf(0x54,0x50,1,2,2,0,(raw.size ushr 8).toByte(),raw.size.toByte())+raw
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key,"HmacSHA256"))
        mac.update("TRAKSOS-MINI-PASSIVE-V1\u0000".toByteArray(Charsets.US_ASCII))
        return body+mac.doFinal(body)
    }
    @Test fun serializedDownloadAndExplicitReview(){
        val bytes=packet()
        val p=MiniPassiveGattPlan(MiniPassivePageReceiver(key,MiniPassivePath.KLINE,0))
        var now=1L;var op=p.begin(now)
        for(i in 0 until (bytes.size+13)/14){
            assertArrayEquals(byteArrayOf(0x50,1,i.toByte(),(i ushr 8).toByte()),(op as MiniPassiveGattOp.WriteSelector).bytes)
            assertEquals(MiniPassiveGattOp.ReadPage,p.writeDone(++now,true))
            val from=i*14;val n=minOf(14,bytes.size-from)
            val page=ByteArray(20).apply{
                this[0]=0x50;this[1]=1;this[2]=i.toByte();this[3]=(i ushr 8).toByte()
                this[4]=n.toByte();this[5]=(if(from+n==bytes.size)1 else 0).toByte()
                bytes.copyInto(this,6,from,from+n)
            }
            op=p.readDone(++now,true,page)
        }
        assertNull(op);assertTrue(p.complete)
        val window=p.take()!!;assertNull(p.take())
        val result=MiniPassiveReview.review(window,AutocomRecordedRoute.TRAILER_SIDE,AutocomRecordedFormat.KWP_PASSIVE)
        assertEquals(AutocomRecordedOutcome.PARTIAL,result.outcome);assertTrue(result.researchHints.isEmpty())
        assertEquals(AutocomRecordedOutcome.REJECTED,MiniPassiveReview.review(window,AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedFormat.KWP_PASSIVE).outcome)
    }
    @Test fun unexpectedCallbacksFailClosed(){
        val p=MiniPassiveGattPlan(MiniPassivePageReceiver(key,MiniPassivePath.KLINE,0))
        assertNotNull(p.begin(1));assertNull(p.readDone(2,true,ByteArray(20)))
        assertNull(p.take());assertNull(p.begin(3))
    }
    @Test fun iso11992IsNotAutomaticallyUdsOrJ1939(){
        val window=MiniPassiveWindow(MiniPassivePath.ISO11992,"TCWINDOW1 0 0 0 0",0)
        val result=MiniPassiveReview.review(window,AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedFormat.CAN_WINDOW_UDS)
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,result.outcome)
    }
}
