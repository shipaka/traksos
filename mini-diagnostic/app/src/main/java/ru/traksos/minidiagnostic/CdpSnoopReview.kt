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
        val pending=mutableSetOf<Link>()
        val routes=mutableMapOf<Link,Int>()
        val wires=mutableMapOf<Stream,AutocomWireReview>()
        val generations=mutableMapOf<Int,Int>()
        fun retire(handle:Int){
            pending.removeAll{it.handle==handle}
            routes.keys.removeAll{it.handle==handle}
            generations[handle]=(generations[handle]?:0)+1
        }
        var packets=0;var total=16;var invalid=0;var skipped=0;var incomplete=false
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
                if(dropped!=0)incomplete=true
                val b=ByteArray(incl);d.readFully(b);packets++;total+=incl+24
                val incoming=flags and 1!=0
                // Disconnection and reset invalidate any mapping. Do not mix reused handles.
                if(u(b,0)==4 && b.size>=7 && u(b,1)==5){
                    val handle=le(b,4) and 0xFFF
                    retire(handle)
                    continue
                }
                if(u(b,0)!=2)continue
                if(b.size<9){invalid++;continue}
                val acl=le(b,1);val handle=acl and 0xFFF;val pb=(acl shr 12) and 3
                if(pb==1||le(b,3)!=b.size-5||le(b,5)!=b.size-9){
                    skipped++;incomplete=true;continue
                }
                val cid=le(b,7)
                if(cid==1){
                    var at=9
                    while(at+4<=b.size){
                        val code=u(b,at);val n=le(b,at+2);val x=at+4
                        if(x+n>b.size){invalid++;break}
                        if(code==2 && n==4 && le(b,x)==3){
                            val scid=le(b,x+2)
                            if(scid>=64 && pending.size<128)pending.add(Link(handle,incoming,scid))
                        } else if(code==3 && n==8){
                            val dcid=le(b,x);val scid=le(b,x+2);val result=le(b,x+4)
                            val req=Link(handle,!incoming,scid)
                            if(result==0 && dcid>=64 && pending.remove(req)){
                                if(routes.size>=128){incomplete=true;break}
                                routes[Link(handle,!incoming,dcid)]=scid
                                routes[Link(handle,incoming,scid)]=dcid
                            } else if(result!=1)pending.remove(req)
                        } else if(code==6 || code==7){
                            // Conservative: retire all routes for this ACL connection.
                            retire(handle)
                        }
                        at=x+n
                    }
                    if(at!=b.size)incomplete=true
                    continue
                }
                val peer=routes[Link(handle,incoming,cid)]?:continue
                if(b.size<13){invalid++;continue}
                val address=u(b,9);val control=u(b,10);val dlci=address shr 2
                if(address and 1==0||dlci==0)continue
                if(control==255){skipped++;incomplete=true;continue}
                if(control!=239)continue
                val l=u(b,11);val single=l and 1!=0
                if(!single && b.size<14){invalid++;continue}
                val n=(l shr 1) or (if(single)0 else u(b,12) shl 7)
                val start=if(single)12 else 13
                // Length plus one FCS byte. No credit or multiplexed control interpretation.
                if(n!=b.size-start-1 || u(b,b.lastIndex)!=uiFcs(address,control)){invalid++;incomplete=true;continue}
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
