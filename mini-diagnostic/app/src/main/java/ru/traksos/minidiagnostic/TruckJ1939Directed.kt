package ru.traksos.minidiagnostic

// Receive-only observer of directed J1939 TP sessions (RTS/CTS/EOMA).
// One instance per bus. This never sends CTS, requests or acknowledgements.
// Bounded identical retransmissions at completed credit windows and CTS holds; incomplete sessions
// are reported separately and never represented as an empty fault list.
internal class TruckJ1939Directed(private val observer:MiniFreezeCapture?=null) {
    private data class Link(val sender:Int,val receiver:Int)
    private data class Session(val pgn:Int,val size:Int,val count:Int,val maxBlock:Int,
        val bytes:ByteArray,var next:Int=1,var credit:Int=0,var last:Long,
        var highest:Int=0,var blockStart:Int=1,var repeats:Int=0,var held:Boolean=false)
    private val sessions=linkedMapOf<Link,Session>()
    private var lastTime=-1L
    private fun incomplete(link:Link,s:Session,reason:String)=
        TruckCaptureEvent.Incomplete(link.sender,s.pgn,"CMDT DA ${link.receiver}: $reason")

    fun accept(id:Int,payload:ByteArray,atMs:Long):List<TruckCaptureEvent> {
        require(atMs>=0 && atMs>=lastTime)
        lastTime=atMs
        val out=mutableListOf<TruckCaptureEvent>()
        // Observation window limit, not a normative J1939 timer.
        sessions.toMap().forEach { (k,s) ->
            if(atMs-s.last>2000L) { sessions.remove(k);out.add(incomplete(k,s,"OBSERVATION_TIMEOUT")) }
        }
        if(id !in 0..0x1FFFFFFF || ((id ushr 24) and 3)!=0) return out
        val pf=(id ushr 16) and 255
        val dst=(id ushr 8) and 255
        val src=id and 255
        if(pf !in listOf(235,236) || src !in 0..253 || dst !in 0..253 || src==dst) return out
        val forward=Link(src,dst)
        val reverse=Link(dst,src)
        fun fail(k:Link,why:String) {
            sessions.remove(k)?.let { out.add(incomplete(k,it,why)) }
        }
        val b=payload.map { it.toInt() and 255 }
        if(b.size!=8) {
            if(pf==235) fail(forward,"DT_LENGTH")
            else { fail(forward,"CM_LENGTH");fail(reverse,"CM_LENGTH") }
            return out
        }
        if(pf==235) {
            val s=sessions[forward] ?: return out
            if(s.credit<=0 || b[0]!=s.next || s.next>s.count) {
                fail(forward,"DT_SEQUENCE_OR_CREDIT");return out
            }
            val offset=(s.next-1)*7
            val n=minOf(7,s.size-offset)
            if(b.drop(n+1).any { it!=255 }) { fail(forward,"DT_PADDING");return out }
            if(s.next<=s.highest){
                if((0 until n).any{s.bytes[offset+it]!=payload[it+1]}){
                    fail(forward,"RETRANSMIT_CONFLICT");return out
                }
            }else{
                if(s.next!=s.highest+1){fail(forward,"DT_SEQUENCE_OR_CREDIT");return out}
                payload.copyInto(s.bytes,offset,1,n+1)
                s.highest=s.next
            }
            s.next++;s.credit--;s.last=atMs
            return out
        }
        val pgn=b[5] or (b[6] shl 8) or (b[7] shl 16)
        when(b[0]) {
            16 -> {
                fail(forward,"REPLACED")
                if(observer==null) {
                    if(pgn !in listOf(65226,65227)) return out
                } else if(!observer.start(src,pgn)) return out
                val size=b[1] or (b[2] shl 8)
                val count=b[3]
                val validSize=if(observer==null) size in 10..1785 && (size-2)%4==0 else size in 9..1785
                if(!validSize || count!=(size+6)/7 || b[4]==0 || sessions.size>=32) {
                    out.add(TruckCaptureEvent.Incomplete(src,pgn,"CMDT DA $dst: INVALID_RTS_OR_LIMIT"))
                } else sessions[forward]=Session(pgn,size,count,b[4],ByteArray(size),last=atMs)
            }
            17 -> {
                val s=sessions[reverse] ?: return out
                if(s.pgn!=pgn || b[3]!=255 || b[4]!=255 || s.credit!=0){
                    fail(reverse,"CTS_MISMATCH_OR_RETRANSMIT");return out
                }
                if(b[1]==0){
                    if(s.highest==s.count || (b[2]!=255 && b[2]!=s.next)){
                        fail(reverse,"CTS_INVALID_HOLD");return out
                    }
                    s.held=true;s.last=atMs
                    return out
                }
                val start=b[2]
                if(start !in s.blockStart..minOf(s.count,s.highest+1) ||
                    b[1] !in 1..minOf(s.maxBlock,s.count-start+1)){
                    fail(reverse,"CTS_MISMATCH_OR_RETRANSMIT");return out
                }
                if(start<=s.highest && ++s.repeats>2){
                    fail(reverse,"RETRANSMIT_LIMIT");return out
                }
                s.blockStart=start;s.next=start;s.credit=b[1];s.held=false;s.last=atMs
            }
            19 -> {
                val s=sessions[reverse] ?: return out
                val size=b[1] or (b[2] shl 8)
                if(s.pgn!=pgn || size!=s.size || b[3]!=s.count || b[4]!=255 || s.next!=s.count+1 || s.highest!=s.count || s.credit!=0 || s.held) {
                    fail(reverse,"EOMA_MISMATCH")
                } else {
                    sessions.remove(reverse)
                    if(observer!=null) {
                        observer.complete(reverse.sender,s.pgn,s.bytes,"CMDT DA ${reverse.receiver}")
                        return out
                    }
                    val dm=TruckJ1939.decode(s.pgn,reverse.sender,s.bytes)
                    out.add(if(dm==null) incomplete(reverse,s,"INVALID_DM")
                        else TruckCaptureEvent.Complete(dm,"CMDT DA ${reverse.receiver}"))
                }
            }
            255 -> {
                if(sessions[forward]?.pgn==pgn) fail(forward,"ABORT")
                if(sessions[reverse]?.pgn==pgn) fail(reverse,"ABORT")
            }
        }
        return out
    }
    fun finish():List<TruckCaptureEvent> {
        val out=sessions.map { (k,s)->incomplete(k,s,"END_OF_CAPTURE") }
        sessions.clear();lastTime=-1
        return out
    }
}
