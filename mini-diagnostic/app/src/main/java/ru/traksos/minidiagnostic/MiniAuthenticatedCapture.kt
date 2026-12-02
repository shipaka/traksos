package ru.traksos.minidiagnostic

import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

// Authenticated synthetic snapshots only. No live diagnostic transport or commands.
internal enum class MiniCaptureKind(val wire:Int){ CAN(1), KLINE(2) }
internal object MiniAuthenticatedCapture {
    const val HEADER=10
    const val TAG=32
    const val MAX_PAYLOAD=MiniCaptureBinary.MAX_BYTES
    const val MAX_PACKET=HEADER+MAX_PAYLOAD+TAG
    private val domain="TRAKSOS-MINI-CAPTURE-V1\u0000".toByteArray(Charsets.US_ASCII)
    private fun sample(kind:MiniCaptureKind)=when(kind){
        MiniCaptureKind.CAN->MiniBleWindow.sampleBytes()
        MiniCaptureKind.KLINE->MiniBleKline.sampleBytes()
    }
    private fun mac(key:ByteArray,body:ByteArray):ByteArray {
        require(key.size==32)
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key,"HmacSHA256"));mac.update(domain)
        return mac.doFinal(body)
    }
    fun seal(key:ByteArray,kind:MiniCaptureKind,sequence:Long):ByteArray {
        require(sequence in 1..0xffffffffL)
        val raw=sample(kind)
        val body=ByteBuffer.allocate(HEADER+raw.size).order(ByteOrder.BIG_ENDIAN)
            .put(0x54.toByte()).put(0x41.toByte()).put(1.toByte()).put(kind.wire.toByte())
            .putInt(sequence.toInt()).putShort(raw.size.toShort()).put(raw).array()
        return body+mac(key,body)
    }
    // Authentication and exact known synthetic bytes are both required.
    // Returns a type, not a live fault-code result.
    fun verify(key:ByteArray,kind:MiniCaptureKind,sequence:Long,packet:ByteArray):Boolean {
        if(key.size!=32||sequence !in 1..0xffffffffL||packet.size !in (HEADER+TAG+1)..MAX_PACKET)return false
        val b=ByteBuffer.wrap(packet).order(ByteOrder.BIG_ENDIAN)
        if(b.get()!=0x54.toByte()||b.get()!=0x41.toByte()||b.get()!=1.toByte()||
            b.get()!=kind.wire.toByte()||(b.int.toLong() and 0xffffffffL)!=sequence)return false
        val len=b.short.toInt() and 0xffff
        if(len !in 1..MAX_PAYLOAD||packet.size!=HEADER+len+TAG)return false
        val body=packet.copyOfRange(0,HEADER+len)
        return try{
            MiniAdapterAuth.matches(mac(key,body),packet.copyOfRange(HEADER+len,packet.size))&&
                body.copyOfRange(HEADER,body.size).contentEquals(sample(kind))
        }catch(_:java.security.GeneralSecurityException){false}
    }
}
// One-direction receiver bound to a unique session key. Any failure is terminal.
internal class MiniCaptureVerifier(key:ByteArray):AutoCloseable {
    private val secret=key.copyOf()
    private var next=1L
    private var closed=false
    init{require(key.size==32)}
    @Synchronized fun accept(kind:MiniCaptureKind,packet:ByteArray):Boolean{
        if(closed)return false
        if(!MiniAuthenticatedCapture.verify(secret,kind,next,packet)){close();return false}
        next++
        if(next>0xffffffffL)close()
        return true
    }
    @Synchronized override fun close(){closed=true;secret.fill(0)}
}
