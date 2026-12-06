package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream

class CdpSnoopReviewTest {
    private fun b(vararg v:Int)=ByteArray(v.size){v[it].toByte()}
    private fun acl(cid:Int,data:ByteArray):ByteArray {
        val n=data.size
        return b(2,1,32,n+4,0,n,0,cid and 255,cid shr 8)+data
    }
    private fun uih(data:String):ByteArray {
        val bytes=data.toByteArray(Charsets.US_ASCII)
        var crc=255
        for(value in intArrayOf(11,239)){
            crc=crc xor value
            repeat(8){crc=if(crc and 1!=0)(crc shr 1) xor 224 else crc shr 1}
        }
        return b(11,239,(bytes.size shl 1) or 1)+bytes+b(255-crc)
    }
    private fun capture(vararg packets:Pair<Int,ByteArray>, drops:Map<Int,Int> = emptyMap()):ByteArray {
        val out=ByteArrayOutputStream()
        DataOutputStream(out).use{d->
            d.write(b(98,116,115,110,111,111,112,0));d.writeInt(1);d.writeInt(1002)
            for((index,packet) in packets.withIndex()){
                val (flags,p)=packet
                d.writeInt(p.size);d.writeInt(p.size);d.writeInt(flags);d.writeInt(drops[index]?:0);d.writeLong(0);d.write(p)
            }
        }
        return out.toByteArray()
    }
    @Test fun identifiesMappedRfcommFrames(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val res=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,1 to res,
            0 to acl(65,uih("*20A\r")),1 to acl(64,uih("*CDP+\r"))).inputStream())!!
        assertEquals(4,r.packets);assertEquals(1,r.rfcommChannels);assertEquals(2,r.records)
        assertEquals(1,r.counts[AutocomWireKind.METADATA])
        assertFalse(r.incomplete)
    }
    @Test fun ignoresUnmappedTraffic(){
        val r=CdpSnoopReview.review(capture(0 to acl(65,uih("*20A\r"))).inputStream())!!
        assertEquals(0,r.records)
    }
    @Test fun truncatedIsNotComplete(){
        val p=capture(0 to acl(1,b(2,1,4,0,3,0,64,0)))
        val r=CdpSnoopReview.review(p.copyOf(p.size-1).inputStream())!!
        assertTrue(r.incomplete)
    }
    @Test fun responseMustMatchRequestIdentifier(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val wrong=acl(1,b(3,2,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,1 to wrong,0 to acl(65,uih("*20A\r"))).inputStream())!!
        assertEquals(0,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun pendingThenMatchingSuccessIsAccepted(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val pending=acl(1,b(3,1,8,0,65,0,64,0,1,0,0,0))
        val success=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,1 to pending,1 to success,0 to acl(65,uih("*20A\r"))).inputStream())!!
        assertEquals(1,r.records)
        assertFalse(r.incomplete)
    }
    @Test fun droppedPacketsCannotSpliceCommands(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val res=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,1 to res,0 to acl(65,uih("*20")),
            0 to acl(65,uih("A\r")),0 to req,1 to res,0 to acl(65,uih("*20A\r")),
            drops=mapOf(3 to 1,4 to 1,5 to 1,6 to 1)).inputStream())!!
        assertEquals(1,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun resetInvalidatesOldRoute(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val res=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,1 to res,0 to acl(65,uih("*20")),
            0 to b(1,3,12,0),0 to acl(65,uih("A\r")),0 to req,1 to res,
            0 to acl(65,uih("*20A\r"))).inputStream())!!
        assertEquals(1,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun malformedAclCannotSpliceCommands(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val res=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val broken=acl(65,uih("X")).also{it[3]=0}
        val r=CdpSnoopReview.review(capture(0 to req,1 to res,0 to acl(65,uih("*20")),
            0 to broken,0 to acl(65,uih("A\r"))).inputStream())!!
        assertEquals(0,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun duplicateIdentifierWithDifferentCidIsAmbiguous(){
        val req=acl(1,b(2,1,4,0,3,0,64,0))
        val other=acl(1,b(2,1,4,0,3,0,66,0))
        val res=acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0))
        val r=CdpSnoopReview.review(capture(0 to req,0 to other,1 to res,0 to acl(65,uih("*20A\r"))).inputStream())!!
        assertEquals(0,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun rejectsOtherFile(){assertNull(CdpSnoopReview.review(b(1,2,3).inputStream()))}
}
