package ru.traksos.minidiagnostic

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale

// Internal normalized capture record, not Autocom native protocol or a CAN transmit command.
data class MiniCanRecord(val sequence:Long,val millis:Long,val identifier:Int,val extended:Boolean,val bytes:List<Int>)
object MiniCanEnvelope {
    const val SIZE=28
    fun crc(data:ByteArray,count:Int):Int {
        var c=0xFFFF
        for(i in 0 until count){
            c=c xor ((data[i].toInt() and 255) shl 8)
            repeat(8){c=if(c and 0x8000!=0)((c shl 1) xor 0x1021) and 0xFFFF else (c shl 1) and 0xFFFF}
        }
        return c
    }
    private fun valid(r:MiniCanRecord)=r.sequence in 1L..0xFFFFFFFFL && r.millis in 0L..0xFFFFFFFFL &&
        r.identifier in 0..(if(r.extended)0x1FFFFFFF else 0x7FF) &&
        r.bytes.size in 1..8 && r.bytes.all{it in 0..255}
    fun encode(r:MiniCanRecord):ByteArray {
        require(valid(r))
        val b=ByteBuffer.allocate(SIZE).order(ByteOrder.LITTLE_ENDIAN)
        b.put(0x54.toByte()).put(0x43.toByte()).put(1.toByte()).put((if(r.extended)1 else 0).toByte())
        b.put(r.bytes.size.toByte()).put(0.toByte()).putInt(r.sequence.toInt()).putInt(r.millis.toInt()).putInt(r.identifier)
        repeat(8){b.put((r.bytes.getOrNull(it)?:0).toByte())}
        b.putShort(crc(b.array(),SIZE-2).toShort())
        return b.array()
    }
    fun decode(raw:ByteArray):MiniCanRecord? {
        if(raw.size!=SIZE)return null
        fun u(i:Int)=raw[i].toInt() and 255
        if(u(0)!=0x54 || u(1)!=0x43 || u(2)!=1 || u(3)>1 || u(4) !in 1..8 || u(5)!=0)return null
        if(crc(raw,SIZE-2)!=(u(26) or (u(27) shl 8)))return null
        if((18+u(4) until 26).any{u(it)!=0})return null
        val b=ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN)
        val r=MiniCanRecord(b.getInt(6).toLong() and 0xFFFFFFFFL,b.getInt(10).toLong() and 0xFFFFFFFFL,
            b.getInt(14),u(3)==1,(18 until 18+u(4)).map(::u))
        return r.takeIf(::valid)
    }
    // Complete hex records only. A capture gap or reset rejects the batch.
    // No wrapping clocks/sequence, no remote frames, no CAN FD, no authentication.
    fun normalize(input:String,j1939:Boolean):String? {
        if(input.length>TruckOfflineReview.MAX_INPUT)return null
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..256)return null
        var prev:MiniCanRecord?=null
        val rows=mutableListOf<String>()
        for(line in lines){
            if(line.length!=SIZE*2 || !line.matches(Regex("[0-9A-Fa-f]+")))return null
            val r=decode(line.chunked(2).map{it.toInt(16).toByte()}.toByteArray())?:return null
            if(j1939 && !r.extended)return null
            val p=prev
            if(p!=null && (r.sequence!=p.sequence+1 || r.millis<p.millis))return null
            prev=r
            val id=String.format(Locale.ROOT,if(r.extended)"%08X" else "%03X",r.identifier)
            rows.add(r.millis.toString()+" "+id+" "+r.bytes.joinToString(" "){String.format(Locale.ROOT,"%02X",it)})
        }
        return rows.joinToString("\n")
    }
    fun review(input:String,source:String,j1939:Boolean):AutocomRecordedResult {
        val normalized=normalize(input,j1939)?:return AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,
            listOf("Неверный формат CAN-записи, CRC, порядок, тип адреса или пропуск кадров"))
        return if(j1939) AutocomRecordedRouter.review(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,
            AutocomRecordedFormat.J1939_CAPTURE,normalized)
        else TruckIsoTpCapture.review(normalized,source)
    }
}
