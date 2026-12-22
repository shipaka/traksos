package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerSeverityReadTest {
    private fun bytes(vararg b:Int)=ByteArray(b.size){b[it].toByte()}
    private class Fake(vararg val replies:ByteArray?):TrailerSeverityRead.Channel {
        val sent=mutableListOf<ByteArray>()
        override fun exchange(request:ByteArray):ByteArray? {
            sent.add(request)
            return replies[sent.lastIndex]
        }
    }
    private val one=bytes(0x59,7,255,3,0,1)
    private val zero=bytes(0x59,7,255,3,0,0)
    private val list=bytes(0x59,8,255,128,11,0xAB,0xCD,0xEF,9)
    @Test fun countListAndDetail(){
        val link=Fake(one,list,list.copyOf().apply{this[1]=9})
        val result=TrailerSeverityRead.read(link) as TrailerSeverityRead.Result.ListRead
        val row=result.faults.single()
        assertEquals(0xABCDEF,row.code)
        assertEquals(128,row.severity)
        assertEquals(11,row.unit)
        assertEquals(9,row.status)
        assertEquals(TrailerSeverityRead.Result.Detail(row),TrailerSeverityRead.detail(link,row.code))
        assertArrayEquals(bytes(25,7,224,255),link.sent[0])
        assertArrayEquals(bytes(25,8,224,255),link.sent[1])
        assertArrayEquals(bytes(25,9,171,205,239),link.sent[2])
    }
    @Test fun noListOnUnknownFormatOrRefusal(){
        for(first in listOf(null,bytes(0x7F,25,120),bytes(0x7F,25,51),bytes(0x59,7,255,1,0,0),
            bytes(0x59,7,0,3,0,0),bytes(0x59,7,255,3,255,255),bytes(0x59,8,255))){
            val f=Fake(first)
            assertTrue(TrailerSeverityRead.read(f) is TrailerSeverityRead.Result.Incomplete)
            assertEquals(1,f.sent.size)
        }
    }
    @Test fun emptyRequiresTwoConsistentReplies(){
        val empty=bytes(0x59,8,255)
        assertEquals(TrailerSeverityRead.Result.ListRead(255, emptyList()),TrailerSeverityRead.read(Fake(zero,empty)))
        for(reply in listOf(null,bytes(0x59,8,1),bytes(0x59,8,255,0),list,bytes(127,25,120))){
            assertTrue(TrailerSeverityRead.read(Fake(zero,reply)) is TrailerSeverityRead.Result.Incomplete)
        }
        assertTrue(TrailerSeverityRead.read(Fake(one,empty)) is TrailerSeverityRead.Result.Incomplete)
        val partial=TrailerSeverityRead.read(Fake(zero,list)) as TrailerSeverityRead.Result.Incomplete
        assertEquals(0xABCDEF,partial.observed.single().code)
    }
    @Test fun rejectsDuplicateWrongCodeAndCorruptRecord(){
        val twice=list+list.copyOfRange(3,9)
        assertTrue(TrailerSeverityRead.read(Fake(bytes(89,7,255,3,0,2),twice)) is TrailerSeverityRead.Result.Incomplete)
        assertTrue(TrailerSeverityRead.detail(Fake(list.copyOf().apply{this[1]=9}),1) is TrailerSeverityRead.Result.Incomplete)
        for(i in listOf(3,8)){
            assertTrue(TrailerSeverityRead.read(Fake(one,list.copyOf().apply{this[i]=0})) is TrailerSeverityRead.Result.Incomplete)
        }
    }
}
