package ru.traksos.minidiagnostic

// ISO 11992-4:2014 §6.4.2, tables 5–6 and A.3. Basic diagnostics only.
// The caller supplies one already addressed, correlated ISO-TP channel.
// Never use a CDP setup acknowledgement as a UDS reply. No vendor mapping.
internal object TrailerSeverityRead {
    fun interface Channel {
        // One reassembled final PDU or null on timeout. Transport handles timing.
        fun exchange(request:ByteArray):ByteArray?
    }
    data class Fault(val severity:Int,val unit:Int,val code:Int,val status:Int)
    sealed interface Result {
        data class ListRead(val availability:Int,val faults:List<Fault>):Result
        data class Detail(val fault:Fault):Result
        data class Incomplete(val reason:String,val count:Int?=null,
                              val observed:List<Fault> = emptyList()):Result
    }
    private fun ByteArray.u(i:Int)=this[i].toInt() and 255
    private fun ByteArray.failure(sub:Int):String?=when{
        size==3 && u(0)==0x7F && u(1)==0x19 ->
            if(u(2)==0x78)"PENDING" else "NRC_"+MiniKwpServices.hex(u(2))
        size !in 3..4095 || u(0)!=0x59 || u(1)!=sub -> "UNEXPECTED_PDU"
        u(2)==0 -> "NO_STATUS_MASK"
        else -> null
    }
    private fun ByteArray.record(i:Int)=Fault(u(i),u(i+1),
        (u(i+2) shl 16) or (u(i+3) shl 8) or u(i+4),u(i+5))

    // One count and one list, even if the filtered count was zero.
    fun read(channel:Channel):Result {
        val n=channel.exchange(byteArrayOf(0x19,7,0xE0.toByte(),-1))
            ?: return Result.Incomplete("COUNT_TIMEOUT")
        n.failure(7)?.let{return Result.Incomplete(it)}
        if(n.size!=6 || n.u(3)!=3)return Result.Incomplete("NOT_TRAILER_FORMAT")
        val count=(n.u(4) shl 8) or n.u(5)
        val mask=n.u(2)
        if(count>682)return Result.Incomplete("LIST_TOO_LARGE",count)
        val p=channel.exchange(byteArrayOf(0x19,8,0xE0.toByte(),-1))
            ?: return Result.Incomplete("LIST_TIMEOUT",count)
        p.failure(8)?.let{return Result.Incomplete(it,count)}
        if(p.u(2)!=mask || (p.size-3)%6!=0)return Result.Incomplete("LIST_SHAPE",count)
        val rows=mutableListOf<Fault>()
        val seen=mutableSetOf<Int>()
        for(i in 3 until p.size step 6){
            val row=p.record(i)
            if(row.severity !in setOf(0x20,0x40,0x80) || (row.status and mask)==0 ||
                !seen.add(row.code))return Result.Incomplete("RECORD",count,rows)
            rows.add(row)
        }
        if(rows.size!=count)return Result.Incomplete("COUNT_CHANGED",count,rows)
        return Result.ListRead(mask,rows)
    }

    fun detail(channel:Channel,code:Int):Result {
        require(code in 0..0xFFFFFF)
        val p=channel.exchange(byteArrayOf(0x19,9,(code ushr 16).toByte(),
            (code ushr 8).toByte(),code.toByte())) ?: return Result.Incomplete("DETAIL_TIMEOUT")
        p.failure(9)?.let{return Result.Incomplete(it)}
        if(p.size!=9)return Result.Incomplete("DETAIL_SHAPE")
        val row=p.record(3)
        if(row.code!=code || row.severity !in setOf(0,0x20,0x40,0x80))return Result.Incomplete("DETAIL_MISMATCH")
        return Result.Detail(row)
    }
}
