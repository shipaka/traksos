package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAuthenticatedCaptureTest {
    private val key=ByteArray(32){it.toByte()}
    @Test fun canAndKlineAreBoundToTypeAndSequence(){
        val v=MiniCaptureVerifier(key)
        val can=MiniAuthenticatedCapture.seal(key,MiniCaptureKind.CAN,1)
        val kline=MiniAuthenticatedCapture.seal(key,MiniCaptureKind.KLINE,2)
        assertTrue(v.accept(MiniCaptureKind.CAN,can))
        assertTrue(v.accept(MiniCaptureKind.KLINE,kline))
        assertFalse(v.accept(MiniCaptureKind.KLINE,kline))
        assertFalse(v.accept(MiniCaptureKind.CAN,MiniAuthenticatedCapture.seal(key,MiniCaptureKind.CAN,3)))
    }
    @Test fun wireSizesMatchSealedPayloadsAndFragmentCounts(){
        for((kind,message,expectedSize,expectedPages) in listOf(
            CaptureSize(MiniCaptureKind.CAN,MiniAuthMessage.CAN_CAPTURE,276,18),
            CaptureSize(MiniCaptureKind.KLINE,MiniAuthMessage.KLINE_CAPTURE,92,6))){
            val packet=MiniAuthenticatedCapture.seal(key,kind,1)
            assertEquals(expectedSize,packet.size)
            assertEquals(packet.size,message.size)
            val pages=MiniAuthBleFraming.encode(message,packet)
            assertEquals(expectedPages,pages.size)
            val receiver=MiniAuthFrameReceiver(message,0)
            pages.forEachIndexed{i,page->
                assertEquals(if(i==pages.lastIndex)MiniAuthFrameState.COMPLETE else MiniAuthFrameState.MORE,
                    receiver.accept(page,i.toLong()))
            }
            assertArrayEquals(packet,receiver.take(pages.size.toLong()))
        }
    }
    private data class CaptureSize(val kind:MiniCaptureKind,val message:MiniAuthMessage,val expectedSize:Int,val expectedPages:Int)
    @Test fun anyTamperingOrPartialPacketFailsClosed(){
        val p=MiniAuthenticatedCapture.seal(key,MiniCaptureKind.CAN,1)
        for(i in listOf(0,3,7,9,10,p.lastIndex)){
            val changed=p.copyOf().also{it[i]=(it[i].toInt() xor 1).toByte()}
            val v=MiniCaptureVerifier(key)
            assertFalse(v.accept(MiniCaptureKind.CAN,changed))
            assertFalse(v.accept(MiniCaptureKind.CAN,p))
        }
        assertFalse(MiniCaptureVerifier(key).accept(MiniCaptureKind.CAN,p.copyOf(p.size-1)))
        assertFalse(MiniCaptureVerifier(key).accept(MiniCaptureKind.CAN,p+byteArrayOf(0)))
        assertFalse(MiniCaptureVerifier(ByteArray(32)).accept(MiniCaptureKind.CAN,p))
        assertFalse(MiniCaptureVerifier(key).accept(MiniCaptureKind.KLINE,p))
    }
}
