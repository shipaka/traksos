package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream

class CdpSnoopReviewTest {
    private fun b(vararg v:Int)=ByteArray(v.size){v[it].toByte()}
    private fun pdu(cid:Int,data:ByteArray):ByteArray =
        b(data.size and 255,data.size shr 8,cid and 255,cid shr 8)+data
    private fun rawAcl(data:ByteArray,handle:Int=1,pb:Int=2,bc:Int=0):ByteArray {
        return b(2,handle and 255,(handle shr 8) or (pb shl 4) or (bc shl 6),data.size and 255,data.size shr 8)+data
    }
    private fun acl(cid:Int,data:ByteArray,handle:Int=1):ByteArray=rawAcl(pdu(cid,data),handle)
    private fun split(data:ByteArray,cut:Int,handle:Int=1,startPb:Int=2)=listOf(
        rawAcl(data.copyOfRange(0,cut),handle,startPb),rawAcl(data.copyOfRange(cut,data.size),handle,1))
    private fun negotiation(handle:Int=1)=listOf(
        0 to acl(1,b(2,1,4,0,3,0,64,0),handle),
        1 to acl(1,b(3,1,8,0,65,0,64,0,0,0,0,0),handle))
    private fun review(packets:List<Pair<Int,ByteArray>>,drops:Map<Int,Int> = emptyMap())=
        CdpSnoopReview.review(capture(*packets.toTypedArray(),drops=drops).inputStream())!!
    private fun uih(data:String):ByteArray {
        val bytes=data.toByteArray(Charsets.US_ASCII)
        var crc=255
        for(value in intArrayOf(11,239)){
            crc=crc xor value
            repeat(8){crc=if(crc and 1!=0)(crc shr 1) xor 224 else crc shr 1}
        }
        val length=if(bytes.size<128)b((bytes.size shl 1) or 1)else b((bytes.size and 127) shl 1,bytes.size shr 7)
        return b(11,239)+length+bytes+b(255-crc)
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
    @Test fun everyPossibleSingleCutOfNegotiationAndDataIsEquivalent(){
        val messages=negotiation()+listOf(0 to acl(65,uih("*20A\r")),1 to acl(64,uih("*CDP+\r")))
        val baseline=review(messages)
        for(index in messages.indices){
            val (direction,packet)=messages[index]
            val l2cap=packet.copyOfRange(5,packet.size)
            for(cut in 1 until l2cap.size){
                val fragmented=split(l2cap,cut).map{direction to it}
                val result=review(messages.take(index)+fragmented+messages.drop(index+1))
                assertEquals("message $index cut $cut",baseline.copy(packets=baseline.packets+1),result)
            }
        }
    }
    @Test fun byteByByteReassemblyIncludesTheSplitL2capHeader(){
        val complete=negotiation()+listOf(0 to acl(65,uih("*20A\r")),1 to acl(64,uih("*CDP+\r")))
        val fragmented=complete.flatMap{(direction,packet)->packet.drop(5).mapIndexed{index,byte->
            direction to rawAcl(byteArrayOf(byte),pb=if(index==0)2 else 1)
        }}
        assertEquals(review(complete).copy(packets=fragmented.size),review(fragmented))
    }
    @Test fun oppositeDirectionsAndHandlesHaveIndependentFragmentBuffers(){
        val tx=split(pdu(65,uih("*20A\r")),3,1,0)
        val rx=split(pdu(64,uih("*CDP+\r")),5,1)
        val tx2=split(pdu(65,uih("*201\r")),1,2)
        val r=review(negotiation(1)+negotiation(2)+listOf(
            0 to tx[0],1 to rx[0],0 to tx2[0],0 to tx[1],0 to tx2[1],1 to rx[1]))
        assertEquals(2,r.rfcommChannels)
        assertEquals(3,r.records)
        assertEquals(2,r.counts[AutocomWireKind.METADATA])
        assertFalse(r.incomplete)
    }
    @Test fun longRfcommAndTwoLayersOfFragmentationPreserveRecords(){
        val long=uih("*20A\r".repeat(32)+"*20") // two-octet RFCOMM length plus incomplete ASCII
        val pieces=split(pdu(65,long),77)
        val end=split(pdu(65,uih("A\r")),7)
        val r=review(negotiation()+listOf(0 to pieces[0],0 to pieces[1],0 to end[0],0 to end[1]))
        assertEquals(33,r.records)
        assertEquals(33,r.counts[AutocomWireKind.METADATA])
        assertFalse(r.incomplete)
    }
    @Test fun incompleteOrOrphanCannotBecomeARecord(){
        val p=split(pdu(65,uih("*20A\r")),5)
        for(packets in listOf(listOf(0 to p[0]),listOf(0 to p[1]),listOf(0 to p[0],1 to p[1]),
            listOf(0 to p[0],0 to rawAcl(p[1].copyOfRange(5,p[1].size),handle=2,pb=1)))){
            val r=review(negotiation()+packets)
            assertEquals(0,r.records)
            assertTrue(r.incomplete)
        }
    }
    @Test fun overflowOrMalformedAclRestNeverCompletesOldRoute(){
        val p=split(pdu(65,uih("*20A\r")),5)
        val over=rawAcl(p[1].copyOfRange(5,p[1].size)+b(0),pb=1)
        val wrongLength=p[1].copyOf().also{it[3]=0}
        val wrongFcs=p[1].copyOf().also{it[it.lastIndex]=(it.last().toInt() xor 1).toByte()}
        for(broken in listOf(over,wrongLength,wrongFcs)){
            val r=review(negotiation()+listOf(0 to p[0],0 to broken,0 to p[1],0 to acl(65,uih("*20A\r"))))
            assertEquals(0,r.records)
            assertTrue(r.incomplete)
        }
    }
    @Test fun newStartDuringPartialFencesOldRouteAndAllowsFreshNegotiation(){
        val p=split(pdu(65,uih("*20A\r")),5)
        val r=review(negotiation()+listOf(0 to p[0],0 to acl(65,uih("*201\r")),0 to p[1])+
            negotiation()+listOf(0 to acl(65,uih("*20A\r"))))
        assertEquals(1,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun resetDisconnectFlushAndControllerFaultRetirePartialAcl(){
        val p=split(pdu(65,uih("*20A\r")),5)
        val events=listOf(0 to b(1,3,12,0),1 to b(4,5,4,0,1,0,0x13),
            1 to b(4,0x11,2,1,0),1 to b(4,0x39,2,1,0),1 to b(4,0x10,1,1),1 to b(4,0x1A,1,1))
        for(event in events){
            val r=review(negotiation()+listOf(0 to p[0],event,0 to p[1])+
                negotiation()+listOf(0 to acl(65,uih("*20A\r"))))
            assertEquals(1,r.records)
            assertTrue(r.incomplete)
        }
    }
    @Test fun cumulativeDropCounterDiscardsPartialAndRequiresNewRoute(){
        val p=split(pdu(65,uih("*20A\r")),5)
        val packets=negotiation()+listOf(0 to p[0],0 to p[1])+negotiation()+listOf(0 to acl(65,uih("*20A\r")))
        val r=review(packets,(3 until packets.size).associateWith{1})
        assertEquals(1,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun pendingFragmentBudgetClearsAmbiguousRoutes(){
        val p=split(pdu(65,uih("*20A\r")),1)
        val partials=(2..33).map{0 to rawAcl(b(7),handle=it)}
        val r=review(negotiation()+listOf(0 to p[0])+partials+listOf(0 to p[1])+
            negotiation()+listOf(0 to acl(65,uih("*20A\r"))))
        assertEquals(1,r.records)
        assertTrue(r.incomplete)
    }
    @Test fun reservedOrBroadcastFlagsAndCreditsCannotInventData(){
        val payload=pdu(65,uih("*20A\r"))
        val invalid=listOf(0 to rawAcl(payload,pb=3),0 to rawAcl(payload,bc=1),0 to rawAcl(payload,handle=0xFFF),
            1 to rawAcl(pdu(64,uih("*CDP+\r")),pb=0),0 to rawAcl(ByteArray(0)),
            0 to acl(65,uih("*20A\r").also{it[1]=0xFF.toByte()}))
        for(packet in invalid){
            val r=review(negotiation()+packet)
            assertEquals(0,r.records)
            assertTrue(r.incomplete)
        }
    }
    @Test fun truncatedHciEventsOrCommandsFencePartialAcl(){
        val p=split(pdu(65,uih("*20A\r")),5)
        for(broken in listOf(1 to b(4,5),1 to b(4,5,4,0,1,0),0 to b(1,3,12))){
            val r=review(negotiation()+listOf(0 to p[0],broken,0 to p[1]))
            assertEquals(0,r.records)
            assertTrue(r.incomplete)
        }
        assertTrue(review(negotiation().take(1)).incomplete)
    }
}
