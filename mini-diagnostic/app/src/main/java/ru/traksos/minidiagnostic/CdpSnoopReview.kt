package ru.traksos.minidiagnostic

import java.io.DataInputStream
import java.io.EOFException
import java.io.InputStream

// Local, count-only review of Android HCI snoop (H4, link type 1002).
// Does not replay, export addresses, raw frames or enable ECU traffic.
// ACL fragments are joined only within one handle, direction and capture epoch.
// Only complete L2CAP PDUs and unambiguous RFCOMM UIH data are accepted.
// Credit-bearing UIH is deliberately not reconstructed (no verified negotiation).
internal data class CdpSnoopSummary(val packets:Int,val rfcommChannels:Int,val records:Int,
    val invalid:Int,val skipped:Int,val incomplete:Boolean,val counts:Map<AutocomWireKind,Int>)
internal object CdpSnoopReview {
    private const val MAX_BYTES=8*1024*1024
    private const val MAX_PACKETS=20000
    private const val MAX_PARTIAL_ACL=32 // at most 32 × (65535+4) bytes
    private data class Link(val handle:Int,val incoming:Boolean,val cid:Int)
    private data class Request(val link:Link,val identifier:Int)
    private data class AclKey(val handle:Int,val incoming:Boolean)
    // The four-byte L2CAP header itself can be fragmented. Allocate the exact
    // declared PDU only once the header is complete, never from a continuation alone.
    private class PartialAcl {
        private var data=ByteArray(4)
        private var lengthKnown=false
        private var used=0
        fun append(source:ByteArray,offset:Int):Boolean {
            var from=offset
            if(!lengthKnown){
                val take=minOf(4-used,source.size-from)
                source.copyInto(data,used,from,from+take)
                used+=take;from+=take
                if(used<4)return true
                data=data.copyOf(4+(data[0].toInt() and 255)+((data[1].toInt() and 255) shl 8))
                lengthKnown=true
            }
            val rest=source.size-from
            if(rest>data.size-used)return false
            source.copyInto(data,used,from,source.size)
            used+=rest
            return true
        }
        fun complete():ByteArray?=if(lengthKnown && used==data.size)data else null
    }
    private data class Stream(val handle:Int,val incomingCid:Int,val outgoingCid:Int,val dlci:Int,val generation:Int)
    private fun u(b:ByteArray,i:Int)=b[i].toInt() and 255
    private fun le(b:ByteArray,i:Int)=u(b,i) or (u(b,i+1) shl 8)
    private fun uiFcs(address:Int,control:Int):Int {
        var crc=255
        for(value in intArrayOf(address,control)){
            crc=crc xor value
            repeat(8){crc=if(crc and 1!=0)(crc shr 1) xor 224 else crc shr 1}
        }
        return 255-crc
    }
    fun review(input:InputStream):CdpSnoopSummary? {
        val d=DataInputStream(input)
        val header=ByteArray(8)
        try {
            d.readFully(header)
            if(!header.contentEquals(byteArrayOf(98,116,115,110,111,111,112,0))||
                d.readInt()!=1||d.readInt()!=1002)return null
        } catch (_:Exception){return null}
        val pending=mutableSetOf<Request>()
        val routes=mutableMapOf<Link,Int>()
        val wires=mutableMapOf<Stream,AutocomWireReview>()
        val generations=mutableMapOf<Int,Int>()
        val fragments=mutableMapOf<AclKey,PartialAcl>()
        var packets=0;var total=16;var invalid=0;var skipped=0;var incomplete=false
        fun discardFragments(handle:Int){
            if(fragments.keys.removeAll{it.handle==handle})incomplete=true
        }
        fun retire(handle:Int){
            discardFragments(handle)
            pending.removeAll{it.link.handle==handle}
            routes.keys.removeAll{it.handle==handle}
            generations[handle]=(generations[handle]?:0)+1
        }
        fun retireAll(){
            (pending.map{it.link.handle}+routes.keys.map{it.handle}+fragments.keys.map{it.handle}).toSet().forEach{retire(it)}
        }
        var previousDropped=0
        while(true){
            val first=try{d.read()}catch(_:Exception){incomplete=true;break}
            if(first<0)break
            try {
                val orig=(first shl 24) or (d.readUnsignedByte() shl 16) or
                    (d.readUnsignedByte() shl 8) or d.readUnsignedByte()
                val incl=d.readInt();val flags=d.readInt();val dropped=d.readInt()
                d.readLong()
                if(orig!=incl||incl !in 1..65540||incl>MAX_BYTES-total-24||packets>=MAX_PACKETS){
                    incomplete=true;break
                }
                // Drop count is cumulative. A new loss invalidates all inferred routes;
                // subsequent valid negotiation may establish a fresh generation.
                if(dropped!=0)incomplete=true
                if(dropped!=previousDropped){retireAll();incomplete=true;previousDropped=dropped}
                val b=ByteArray(incl);d.readFully(b);packets++;total+=incl+24
                val incoming=flags and 1!=0
                // A reset or successful connection/disconnection starts a new epoch.
                if(u(b,0)==1){
                    if(b.size<4 || u(b,3)!=b.size-4){invalid++;incomplete=true;retireAll();continue}
                    if(le(b,1)==0x0C03 && u(b,3)==0)retireAll()
                    continue
                }
                if(u(b,0)==4){
                    if(b.size<3 || u(b,2)!=b.size-3){invalid++;incomplete=true;retireAll();continue}
                    val event=u(b,1)
                    if(event in setOf(3,5,14,0x10,0x11,0x1A,0x39)){
                        if(event==3||event==5){
                            if(b.size<6){invalid++;incomplete=true;retireAll();continue}
                            if(u(b,3)==0)retire(le(b,4) and 0xFFF)
                        }else if(event==0x11 || event==0x39){
                            // Flush events identify a handle; data on its old route is no longer continuous.
                            if(b.size!=5){invalid++;retireAll()}else retire(le(b,3) and 0xFFF)
                            incomplete=true
                        }else if(event==0x10 || event==0x1A){
                            if(b.size!=4)invalid++
                            retireAll();incomplete=true
                        }else if(b.size>=7 && le(b,4)==0x0C03){retireAll()}
                    }
                    continue
                }
                if(u(b,0)!=2)continue
                if(b.size<5){invalid++;incomplete=true;retireAll();continue}
                val acl=le(b,1);val handle=acl and 0xFFF;val pb=(acl shr 12) and 3
                // Bluetooth Core, Vol 4 Part E §5.4.2: PB=1 continues; 0/2 start.
                // Reject broadcast/reserved flags and incoming non-flushable starts.
                if(handle>0xEFF || (acl shr 14)!=0 || pb==3 || (incoming && pb==0) ||
                    le(b,3)!=b.size-5 || b.size==5){
                    skipped++;incomplete=true;retire(handle);continue
                }
                val aclKey=AclKey(handle,incoming)
                val partial=if(pb==1){
                    // Orphan continuation cannot be joined to RFCOMM data or the opposite direction.
                    fragments[aclKey]
                }else{
                    if(aclKey in fragments){
                        // A new start before the declared end implies a missing PDU.
                        skipped++;incomplete=true;retire(handle)
                    }
                    PartialAcl()
                }
                if(partial==null || !partial.append(b,5)){
                    invalid++;incomplete=true;retire(handle);continue
                }
                val data=partial.complete()
                if(data==null){
                    if(aclKey !in fragments && fragments.size>=MAX_PARTIAL_ACL){
                        // Never evict another partial and later join its trailing bytes.
                        invalid++;incomplete=true;retireAll();continue
                    }
                    fragments[aclKey]=partial
                    continue
                }
                fragments.remove(aclKey)
                val cid=le(data,2)
                if(cid==1){
                    var at=4
                    while(at+4<=data.size){
                        val code=u(data,at);val id=u(data,at+1);val n=le(data,at+2);val x=at+4
                        if(x+n>data.size||id==0){invalid++;incomplete=true;retire(handle);break}
                        if(code==2 && n==4 && le(data,x)==3){
                            val scid=le(data,x+2)
                            val link=Link(handle,incoming,scid)
                            val request=Request(link,id)
                            // Same identifier with a different CID, or reused CID with a
                            // different identifier, is ambiguous in an incomplete capture.
                            if(scid<64||pending.size>=128||pending.any{it.link.handle==handle && it.link.incoming==incoming && it!=request && (it.link==link||it.identifier==id)}){
                                invalid++;incomplete=true;retire(handle)
                            }else pending.add(request)
                        } else if(code==3 && n==8){
                            val dcid=le(data,x);val scid=le(data,x+2);val result=le(data,x+4)
                            val req=Request(Link(handle,!incoming,scid),id)
                            if(result==0){
                                val tx=Link(handle,!incoming,dcid);val rx=Link(handle,incoming,scid)
                                if(dcid<64||scid<64||!pending.remove(req)||routes.size>=127||tx in routes||rx in routes){
                                    invalid++;incomplete=true;retire(handle)
                                }else{
                                    routes[tx]=scid;routes[rx]=dcid
                                }
                            }else if(result!=1)pending.remove(req)
                        } else if(code==6 || code==7){
                            // Conservative: retire all routes for this ACL connection.
                            retire(handle)
                        }
                        at=x+n
                    }
                    if(at!=data.size){incomplete=true;retire(handle)}
                    continue
                }
                val peer=routes[Link(handle,incoming,cid)]?:continue
                if(data.size<8){invalid++;incomplete=true;retire(handle);continue}
                val address=u(data,4);val control=u(data,5);val dlci=address shr 2
                if(address and 1==0||dlci==0)continue
                if(control==255){skipped++;incomplete=true;retire(handle);continue}
                // DISC, DM and SABM on a data DLCI are not a continuation of its old byte stream.
                if((control and 0xEF) in setOf(0x43,0x0F,0x2F)){
                    discardFragments(handle)
                    generations[handle]=(generations[handle]?:0)+1
                    continue
                }
                if(control!=239)continue
                val l=u(data,6);val single=l and 1!=0
                if(!single && data.size<9){invalid++;incomplete=true;retire(handle);continue}
                val n=(l shr 1) or (if(single)0 else u(data,7) shl 7)
                val start=if(single)7 else 8
                // Length plus one FCS byte. No credit or multiplexed control interpretation.
                if(n!=data.size-start-1 || u(data,data.lastIndex)!=uiFcs(address,control)){invalid++;incomplete=true;retire(handle);continue}
                val key=Stream(handle,if(incoming)cid else peer,if(incoming)peer else cid,dlci,generations[handle]?:0)
                if(key !in wires && wires.size>=32){incomplete=true;break}
                wires.getOrPut(key){AutocomWireReview()}.feed(!incoming,data.copyOfRange(start,start+n))
            } catch(_:EOFException){incomplete=true;break}
              catch(_:Exception){incomplete=true;break}
        }
        if(fragments.isNotEmpty() || pending.isNotEmpty())incomplete=true
        val summaries=wires.values.map{it.finish()}
        val counts=mutableMapOf<AutocomWireKind,Int>()
        summaries.flatMap{it.records}.forEach{counts[it.kind]=(counts[it.kind]?:0)+1}
        return CdpSnoopSummary(packets,wires.size,summaries.sumOf{it.records.size},
            invalid+summaries.sumOf{it.invalid},skipped,
            incomplete||summaries.any{it.incomplete},counts)
    }
}
