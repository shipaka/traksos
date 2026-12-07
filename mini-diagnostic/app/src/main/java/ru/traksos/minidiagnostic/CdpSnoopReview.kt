package ru.traksos.minidiagnostic

import java.io.DataInputStream
import java.io.EOFException
import java.io.InputStream

// Local, count-only review of Android HCI snoop (H4, link type 1002).
// Does not replay, export addresses, raw frames or enable ECU traffic.
// Only complete ACL/L2CAP packets and unambiguous RFCOMM UIH data are accepted.
// Fragmented ACL and credit-bearing UIH are deliberately not reconstructed.
internal data class CdpSnoopSummary(val packets:Int,val rfcommChannels:Int,val records:Int,
    val invalid:Int,val skipped:Int,val incomplete:Boolean,val counts:Map<AutocomWireKind,Int>)
internal object CdpSnoopReview {
    private const val MAX_BYTES=8*1024*1024
    private const val MAX_PACKETS=20000
    private data class Link(val handle:Int,val incoming:Boolean,val cid:Int)
    private data class Request(val link:Link,val identifier:Int)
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
        fun retire(handle:Int){
            pending.removeAll{it.link.handle==handle}
            routes.keys.removeAll{it.handle==handle}
            generations[handle]=(generations[handle]?:0)+1
        }
        fun retireAll(){
            (pending.map{it.link.handle}+routes.keys.map{it.handle}).toSet().forEach{retire(it)}
        }
        var packets=0;var total=16;var invalid=0;var skipped=0;var incomplete=false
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
                if(u(b,0)==1 && b.size==4 && le(b,1)==0x0C03 && u(b,3)==0){retireAll();continue}
                if(u(b,0)==4 && b.size>=3){
                    val event=u(b,1)
                    if(event==3||event==5||event==14){
                        if(u(b,2)!=b.size-3){invalid++;incomplete=true;retireAll();continue}
                        if(event==3||event==5){
                            if(b.size<6){invalid++;incomplete=true;retireAll();continue}
                            if(u(b,3)==0)retire(le(b,4) and 0xFFF)
                        }else if(b.size>=7 && le(b,4)==0x0C03){retireAll()}
                    }
                    continue
                }
                if(u(b,0)!=2)continue
                if(b.size<9){invalid++;incomplete=true;retireAll();continue}
                val acl=le(b,1);val handle=acl and 0xFFF;val pb=(acl shr 12) and 3
                if(pb==1||le(b,3)!=b.size-5||le(b,5)!=b.size-9){
                    skipped++;incomplete=true;retire(handle);continue
                }
                val cid=le(b,7)
                if(cid==1){
                    var at=9
                    while(at+4<=b.size){
                        val code=u(b,at);val id=u(b,at+1);val n=le(b,at+2);val x=at+4
                        if(x+n>b.size||id==0){invalid++;incomplete=true;retire(handle);break}
                        if(code==2 && n==4 && le(b,x)==3){
                            val scid=le(b,x+2)
                            val link=Link(handle,incoming,scid)
                            val request=Request(link,id)
                            // Same identifier with a different CID, or reused CID with a
                            // different identifier, is ambiguous in an incomplete capture.
                            if(scid<64||pending.size>=128||pending.any{it.link.handle==handle && it.link.incoming==incoming && it!=request && (it.link==link||it.identifier==id)}){
                                invalid++;incomplete=true;retire(handle)
                            }else pending.add(request)
                        } else if(code==3 && n==8){
                            val dcid=le(b,x);val scid=le(b,x+2);val result=le(b,x+4)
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
                    if(at!=b.size){incomplete=true;retire(handle)}
                    continue
                }
                val peer=routes[Link(handle,incoming,cid)]?:continue
                if(b.size<13){invalid++;incomplete=true;retire(handle);continue}
                val address=u(b,9);val control=u(b,10);val dlci=address shr 2
                if(address and 1==0||dlci==0)continue
                if(control==255){skipped++;incomplete=true;retire(handle);continue}
                // DISC, DM and SABM on a data DLCI are not a continuation of its old byte stream.
                if((control and 0xEF) in setOf(0x43,0x0F,0x2F)){
                    generations[handle]=(generations[handle]?:0)+1
                    continue
                }
                if(control!=239)continue
                val l=u(b,11);val single=l and 1!=0
                if(!single && b.size<14){invalid++;incomplete=true;retire(handle);continue}
                val n=(l shr 1) or (if(single)0 else u(b,12) shl 7)
                val start=if(single)12 else 13
                // Length plus one FCS byte. No credit or multiplexed control interpretation.
                if(n!=b.size-start-1 || u(b,b.lastIndex)!=uiFcs(address,control)){invalid++;incomplete=true;retire(handle);continue}
                val key=Stream(handle,if(incoming)cid else peer,if(incoming)peer else cid,dlci,generations[handle]?:0)
                if(key !in wires && wires.size>=32){incomplete=true;break}
                wires.getOrPut(key){AutocomWireReview()}.feed(!incoming,b.copyOfRange(start,start+n))
            } catch(_:EOFException){incomplete=true;break}
              catch(_:Exception){incomplete=true;break}
        }
        val summaries=wires.values.map{it.finish()}
        val counts=mutableMapOf<AutocomWireKind,Int>()
        summaries.flatMap{it.records}.forEach{counts[it.kind]=(counts[it.kind]?:0)+1}
        return CdpSnoopSummary(packets,wires.size,summaries.sumOf{it.records.size},
            invalid+summaries.sumOf{it.invalid},skipped,
            incomplete||summaries.any{it.incomplete},counts)
    }
}
