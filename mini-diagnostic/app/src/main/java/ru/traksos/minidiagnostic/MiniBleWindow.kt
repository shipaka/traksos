package ru.traksos.minidiagnostic

// Indexed pull of an immutable TW v1 container. Only the bench service uses this.
object MiniBleWindow {
    const val SELECT="7e625a1b-5721-4cde-a84b-9e5fd1287410"
    const val PAGE="7e625a1c-5721-4cde-a84b-9e5fd1287410"
    const val PAYLOAD=14
    const val MAX_PAGES=(MiniCaptureBinary.MAX_BYTES+PAYLOAD-1)/PAYLOAD
    val sampleRecords=(1..8).map { i ->
        MiniCanFragments.sample.copy(sequence=i.toLong(),millis=i*10L)
    }
    fun selector(index:Int):ByteArray {
        require(index in 0 until MAX_PAGES)
        return byteArrayOf(0x57,1,index.toByte(),(index ushr 8).toByte())
    }
    fun page(raw:ByteArray,index:Int):ByteArray {
        require(raw.size in MiniCaptureBinary.HEADER..MiniCaptureBinary.MAX_BYTES)
        require(index in 0 until MAX_PAGES && index*PAYLOAD<raw.size)
        val start=index*PAYLOAD
        val n=minOf(PAYLOAD,raw.size-start)
        return ByteArray(20).apply{
            this[0]=0x57;this[1]=1;this[2]=index.toByte();this[3]=(index ushr 8).toByte()
            this[4]=n.toByte();this[5]=(if(start+n==raw.size)1 else 0).toByte()
            raw.copyInto(this,6,start,start+n)
        }
    }
    fun sampleBytes():ByteArray=MiniCaptureBinary.header(sampleRecords.size)+
        sampleRecords.fold(byteArrayOf()){a,r->a+MiniCanEnvelope.encode(r)}
}
enum class WindowPullState { MORE, COMPLETE, FAILED }
class MiniBleWindowReceiver {
    private val receiver=MiniCaptureBinaryReceiver()
    private var start:Long?=null
    private var last=0L
    var nextIndex=0
        private set
    var state=WindowPullState.MORE
        private set
    var text:String?=null
        private set
    private fun fail():WindowPullState {state=WindowPullState.FAILED;text=null;return state}
    fun accept(raw:ByteArray,now:Long):WindowPullState {
        if(state!=WindowPullState.MORE||raw.size!=20||now<0||nextIndex>=MiniBleWindow.MAX_PAGES)return fail()
        val first=start?:now.also{start=it;last=it}
        if(now<last||now-last>=2000L||now-first>=10000L)return fail()
        last=now
        fun u(i:Int)=raw[i].toInt() and 255
        val index=u(2) or (u(3) shl 8)
        val n=u(4);val final=u(5)
        if(u(0)!=0x57||u(1)!=1||index!=nextIndex||n !in 1..14||final !in 0..1||
            (final==0&&n!=14)||(6+n until 20).any{u(it)!=0})return fail()
        if(!receiver.feed(raw.copyOfRange(6,6+n)))return fail()
        nextIndex++
        if(final==1){
            text=receiver.finish()?:return fail()
            state=WindowPullState.COMPLETE
        } else if(nextIndex>=MiniBleWindow.MAX_PAGES)return fail()
        return state
    }
}
