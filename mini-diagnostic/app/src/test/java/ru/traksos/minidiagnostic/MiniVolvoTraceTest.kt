package ru.traksos.minidiagnostic

import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Test

class MiniVolvoTraceTest {
    private fun le(vararg ints:Int):ByteArray {
        val b=ByteBuffer.allocate(4*ints.size).order(ByteOrder.LITTLE_ENDIAN)
        for(i in ints)b.putInt(i)
        return b.array()
    }
    private fun block(type:Int,body:ByteArray):ByteArray {
        val padded=body.copyOf((body.size+3)/4*4)
        val n=padded.size+12
        return le(type,n)+padded+le(n)
    }
    private fun frame(text:String,dir:Int,h:Int=1):ByteArray {
        val msg=(text+"\r").toByteArray()
        val n=17+msg.size
        val packet=byteArrayOf(0,0,0,dir.toByte(),2,h.toByte(),0,(n-9).toByte(),0,
            (n-13).toByte(),0,65,0,9,0xEF.toByte(),(msg.size*2+1).toByte())+msg+byteArrayOf(0)
        return block(6,le(0,0,0,packet.size,packet.size)+packet)
    }
    @Test fun fullRecordAndBoundaries(){
        val header=block(0x0A0D0D0A,le(0x1A2B3C4D,1,-1,-1))+block(1,le(201,65535))
        val open=header+frame("*66F_80",0)
        val close=frame("*607",0)+frame("*1",1)
        val data=open+frame("*Wrong cable!",1)+close
        fun result(bytes:ByteArray)=MiniVolvoTrace.scan(bytes.inputStream()).single()
        check(result(data).status?.contains("кабель")==true)
        check(result(open+frame("*255",1)+close).status?.contains("закрытие подтверждено")==true)
        check(result(open+frame("*255",1,2)+close).status==null)
        check(runCatching{result(data.copyOf(data.size-1))}.isFailure)
    }
    @Test fun noCrossBrandConfirmation(){
        val rows=MiniProfileIndex.rows.filter(MiniUdsProfileCheck::accepts)
        check(rows.size==70)
        check(rows.count{MiniVolvoTrace.note(it)!!.startsWith("Совпало")}==5)
        check(rows.count{MiniVolvoTrace.note(it)!!.startsWith("Только")}==4)
    }
}
