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
    private fun capture(vararg packets:Pair<Int,ByteArray>):ByteArray {
        val out=ByteArrayOutputStream()
        DataOutputStream(out).use{d->
            d.write(b(98,116,115,110,111,111,112,0));d.writeInt(1);d.writeInt(1002)
            for((flags,p) in packets){
                d.writeInt(p.size);d.writeInt(p.size);d.writeInt(flags);d.writeInt(0);d.writeLong(0);d.write(p)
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
    @Test fun rejectsOtherFile(){assertNull(CdpSnoopReview.review(b(1,2,3).inputStream()))}
}
