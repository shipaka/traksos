package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class MiniPassivePageReceiverTest {
    private val key=ByteArray(32){it.toByte()}
    private fun packet(raw:ByteArray,path:MiniPassivePath):ByteArray{
        val body=byteArrayOf(0x54,0x50,1,path.wire.toByte(),path.format.toByte(),0,
            (raw.size ushr 8).toByte(),raw.size.toByte())+raw
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key,"HmacSHA256"))
        mac.update("TRAKSOS-MINI-PASSIVE-V1\u0000".toByteArray(Charsets.US_ASCII))
        return body+mac.doFinal(body)
    }
    private fun pages(p:ByteArray)=(0 until (p.size+13)/14).map{i->
        val from=i*14;val n=minOf(14,p.size-from)
        ByteArray(20).apply{
            this[0]=0x50;this[1]=1;this[2]=i.toByte();this[3]=(i ushr 8).toByte()
            this[4]=n.toByte();this[5]=(if(from+n==p.size)1 else 0).toByte()
            p.copyInto(this,6,from,from+n)
        }
    }
    @Test fun fullCanWindowUsesSixteenBitPageIndices(){
        val raw=MiniCaptureBinary.header(128)+(1..128).fold(byteArrayOf()){acc,i->
            acc+MiniCanEnvelope.encode(MiniCanFragments.sample.copy(sequence=i.toLong(),millis=i.toLong()))
        }
        val frames=pages(packet(raw,MiniPassivePath.ISO11898))
        assertTrue(frames.size>256)
        val r=MiniPassivePageReceiver(key,MiniPassivePath.ISO11898,0)
        frames.forEachIndexed{i,page->
            assertArrayEquals(byteArrayOf(0x50,1,i.toByte(),(i ushr 8).toByte()),r.selector())
            assertEquals(if(i==frames.lastIndex)MiniPassivePageState.COMPLETE else MiniPassivePageState.MORE,r.accept(i.toLong(),page))
        }
        assertEquals(128,r.take()?.count);assertNull(r.take())
    }
    @Test fun missingOrTamperedPagesNeverPublish(){
        val frames=pages(packet(MiniBleKline.SAMPLE.toByteArray(),MiniPassivePath.KLINE))
        val r=MiniPassivePageReceiver(key,MiniPassivePath.KLINE,0)
        assertEquals(MiniPassivePageState.FAILED,r.accept(1,frames[1]))
        assertNull(r.take())
        val bad=MiniPassivePageReceiver(key,MiniPassivePath.KLINE,0)
        frames.forEachIndexed{i,page->
            val bytes=page.copyOf()
            if(i==1)bytes[7]=(bytes[7].toInt() xor 1).toByte()
            bad.accept(i.toLong(),bytes)
        }
        assertEquals(MiniPassivePageState.FAILED,bad.state);assertNull(bad.take())
        assertFalse(MiniPassivePageReceiver(key,MiniPassivePath.KLINE,0).tick(1000))
    }
    @Test fun downloadRevokesHeartbeatAuthority(){
        val phone=MiniHeartbeatSession(key,true,0);val peer=MiniHeartbeatSession(key,false,0)
        assertTrue(peer.accept(1,phone.next(1)!!));assertTrue(phone.accept(2,peer.next(2)!!))
        val r=phone.beginPassiveTransfer(3,MiniPassivePath.KLINE)!!
        assertNull(phone.next(4))
        assertNull(phone.beginPassiveTransfer(4,MiniPassivePath.KLINE))
        pages(packet(MiniBleKline.SAMPLE.toByteArray(),MiniPassivePath.KLINE)).forEachIndexed{i,p->r.accept(4L+i,p)}
        assertEquals(2,r.take()?.count)
    }
}
