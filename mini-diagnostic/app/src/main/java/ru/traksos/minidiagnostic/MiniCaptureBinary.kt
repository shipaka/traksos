package ru.traksos.minidiagnostic

import java.io.InputStream
import java.util.Locale

// Portable binary export of a finite capture. CRC is corruption detection, not authentication.
object MiniCaptureBinary {
    const val HEADER=10
    const val MAX_RECORDS=128
    const val MAX_BYTES=HEADER+MAX_RECORDS*MiniCanEnvelope.SIZE
    fun header(count:Int):ByteArray {
        require(count in 0..MAX_RECORDS)
        val h=byteArrayOf(0x54,0x57,1,0,count.toByte(),(count ushr 8).toByte(),0,0,0,0)
        val crc=MiniCanEnvelope.crc(h,8)
        h[8]=crc.toByte();h[9]=(crc ushr 8).toByte()
        return h
    }
    fun count(h:ByteArray):Int? {
        if(h.size!=HEADER)return null
        fun u(i:Int)=h[i].toInt() and 255
        if(u(0)!=0x54||u(1)!=0x57||u(2)!=1||u(3)!=0||u(6)!=0||u(7)!=0)return null
        if(MiniCanEnvelope.crc(h,8)!=(u(8) or (u(9) shl 8)))return null
        return (u(4) or (u(5) shl 8)).takeIf{it in 0..MAX_RECORDS}
    }
    // Read a bounded number of bytes, including one extra to detect trailing data.
    fun read(input:InputStream):String? {
        val receiver=MiniCaptureBinaryReceiver()
        val chunk=ByteArray(256)
        var total=0
        while(true){
            val n=input.read(chunk,0,minOf(chunk.size,MAX_BYTES+1-total))
            if(n<0)return receiver.finish()
            if(n==0||n>MAX_BYTES-total)return null
            total+=n
            if(!receiver.feed(chunk,n))return null
        }
    }
}

class MiniCaptureBinaryReceiver {
    private val header=ByteArray(MiniCaptureBinary.HEADER)
    private var headerUsed=0
    private var expected:Int?=null
    private val record=ByteArray(MiniCanEnvelope.SIZE)
    private var used=0
    private var failed=false
    private var closed=false
    private var lastTime=0L
    private val lines=mutableListOf<String>()
    private fun reject():Boolean {
        failed=true;lines.clear();header.fill(0);record.fill(0);return false
    }
    fun feed(chunk:ByteArray,length:Int=chunk.size):Boolean {
        if(failed||closed||length !in 0..chunk.size)return reject()
        for(i in 0 until length){
            if(expected==null){
                header[headerUsed++]=chunk[i]
                if(headerUsed==header.size)expected=MiniCaptureBinary.count(header)?:return reject()
                continue
            }
            if(lines.size>=expected!!)return reject()
            record[used++]=chunk[i]
            if(used==record.size){
                val r=MiniCanEnvelope.decode(record)?:return reject()
                if(r.sequence!=lines.size+1L||r.millis<lastTime)return reject()
                lastTime=r.millis
                lines.add(record.joinToString(""){String.format(Locale.ROOT,"%02X",it.toInt() and 255)})
                used=0
            }
        }
        return true
    }
    // Only the explicit end of the input publishes a complete window.
    fun finish():String? {
        if(closed||failed||expected==null||used!=0||lines.size!=expected){reject();return null}
        closed=true
        return (listOf("TCWINDOW1 "+lines.size+" 0 0 0")+lines).joinToString("\n")
    }
}
