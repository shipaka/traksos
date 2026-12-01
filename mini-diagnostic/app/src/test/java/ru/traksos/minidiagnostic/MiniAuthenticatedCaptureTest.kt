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
