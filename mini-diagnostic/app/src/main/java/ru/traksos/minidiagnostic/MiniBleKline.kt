package ru.traksos.minidiagnostic

// Synthetic-only channel; deliberately not an import or a real diagnostic result.
object MiniBleKline {
    const val SELECT="7e625a1d-5721-4cde-a84b-9e5fd1287410"
    const val PAGE="7e625a1e-5721-4cde-a84b-9e5fd1287410"
    const val MAX_BYTES=256
    const val PAYLOAD=14
    const val MAX_PAGES=(MAX_BYTES+PAYLOAD-1)/PAYLOAD
    const val SAMPLE="KLINE1 2 0 0 0\n0 81F1\n10 105ADC81F1105ADC\n"
    fun selector(index:Int):ByteArray {
        require(index in 0 until MAX_PAGES)
        return byteArrayOf(0x4b,1,index.toByte(),(index ushr 8).toByte())
    }
    fun sampleBytes():ByteArray {
        val text=SAMPLE.toByteArray(Charsets.US_ASCII)
        val head=byteArrayOf(0x4b,0x4c,1,0,text.size.toByte(),(text.size ushr 8).toByte())+text
        val crc=MiniCanEnvelope.crc(head,head.size)
        return head+byteArrayOf(crc.toByte(),(crc ushr 8).toByte())
    }
    fun page(raw:ByteArray,index:Int):ByteArray {
        require(raw.size in 8..MAX_BYTES&&index in 0 until MAX_PAGES&&index*PAYLOAD<raw.size)
        val start=index*PAYLOAD;val n=minOf(PAYLOAD,raw.size-start)
        return ByteArray(20).apply{
            this[0]=0x4b;this[1]=1;this[2]=index.toByte();this[3]=(index ushr 8).toByte()
            this[4]=n.toByte();this[5]=(if(start+n==raw.size)1 else 0).toByte()
            raw.copyInto(this,6,start,start+n)
        }
    }
}
class MiniBleKlineReceiver {
    private val bytes=ByteArray(MiniBleKline.MAX_BYTES)
    private var used=0
    private var first:Long?=null
    private var last=0L
    var nextIndex=0
        private set
    var state=WindowPullState.MORE
        private set
    private fun fail():WindowPullState {state=WindowPullState.FAILED;bytes.fill(0);used=0;return state}
    fun accept(raw:ByteArray,now:Long):WindowPullState {
        if(state!=WindowPullState.MORE||raw.size!=20||now<0||nextIndex>=MiniBleKline.MAX_PAGES)return fail()
        val started=first?:now.also{first=it;last=it}
        if(now<last||now-last>=2000L||now-started>=10000L)return fail()
        last=now
        fun u(i:Int)=raw[i].toInt() and 255
        val index=u(2) or (u(3) shl 8);val n=u(4);val final=u(5)
        if(u(0)!=0x4b||u(1)!=1||index!=nextIndex||n !in 1..14||final !in 0..1||
            (final==0&&n!=14)||(6+n until 20).any{u(it)!=0}||n>bytes.size-used)return fail()
        raw.copyInto(bytes,used,6,6+n);used+=n;nextIndex++
        if(final==0)return if(nextIndex>=MiniBleKline.MAX_PAGES)fail() else state
        val expected=MiniBleKline.sampleBytes()
        // Exact comparison includes header, length, CRC, and all bytes. A
        // different valid capture is NOT accepted as bench evidence.
        if(used!=expected.size||!bytes.copyOf(used).contentEquals(expected))return fail()
        val reviewed=MiniKlinePassive.review(MiniBleKline.SAMPLE)
        if(reviewed.outcome!=AutocomRecordedOutcome.PARTIAL||reviewed.details.firstOrNull()!="Кадров KWP: 2")return fail()
        bytes.fill(0);used=0;state=WindowPullState.COMPLETE;return state
    }
}
