package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class MiniPassiveAuthenticatedTest {
    private val key=ByteArray(32){it.toByte()}
    private fun packet(path:MiniPassivePath,payload:ByteArray):ByteArray{
        val body=byteArrayOf(0x54,0x50,1,path.wire.toByte(),path.format.toByte(),0,
            (payload.size ushr 8).toByte(),payload.size.toByte())+payload
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key,"HmacSHA256"))
        mac.update("TRAKSOS-MINI-PASSIVE-V1\u0000".toByteArray(Charsets.US_ASCII))
        return body+mac.doFinal(body)
    }
    @Test fun pathsAndFormatsAreNotInterchangeable(){
        val p=packet(MiniPassivePath.ISO11992,MiniBleWindow.sampleBytes())
        assertEquals(8,MiniPassiveAuthenticated.verify(key,MiniPassivePath.ISO11992,p)?.count)
        assertNull(MiniPassiveAuthenticated.verify(key,MiniPassivePath.ISO11898,p))
        assertNull(MiniPassiveAuthenticated.verify(key,MiniPassivePath.KLINE,p))
        val kl=packet(MiniPassivePath.KLINE,MiniBleKline.SAMPLE.toByteArray(Charsets.US_ASCII))
        assertEquals(2,MiniPassiveAuthenticated.verify(key,MiniPassivePath.KLINE,kl)?.count)
        assertNull(MiniPassiveAuthenticated.verify(key,MiniPassivePath.KLINE,kl.copyOf(kl.size-1)))
        kl[kl.lastIndex]=(kl.last().toInt() xor 1).toByte()
        assertNull(MiniPassiveAuthenticated.verify(key,MiniPassivePath.KLINE,kl))
    }
    @Test fun validMacDoesNotBypassContainerChecks(){
        for(text in listOf("KLINE1 2 0 0 0\n0 01\n","KLINE1 1 1 0 0\n0 01\n",
            "KLINE1 2 0 0 0\n2 01\n1 02\n","KLINE1 1 0 0 0\n0 0\n")){
            assertNull(MiniPassiveAuthenticated.verify(key,MiniPassivePath.KLINE,packet(MiniPassivePath.KLINE,text.toByteArray())))
        }
        assertEquals(0,MiniPassiveAuthenticated.verify(key,MiniPassivePath.ISO11898,
            packet(MiniPassivePath.ISO11898,MiniCaptureBinary.header(0)))?.count)
    }
    @Test fun sessionHandoffIsTerminal(){
        val peer=MiniHeartbeatSession(key,false,0)
        val phone=MiniHeartbeatSession(key,true,0)
        val p=packet(MiniPassivePath.KLINE,MiniBleKline.SAMPLE.toByteArray())
        assertTrue(peer.accept(1,phone.next(1)!!))
        assertTrue(phone.accept(2,peer.next(2)!!))
        assertNotNull(phone.acceptPassive(3,MiniPassivePath.KLINE,p))
        assertNull(phone.acceptPassive(4,MiniPassivePath.KLINE,p))
        assertNull(phone.next(5))
    }
}
