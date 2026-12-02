package ru.traksos.minidiagnostic

// One terminal download, only after the caller has ended heartbeat authority.
// No partial results or automatic persistence. Final MAC is mandatory.
internal enum class MiniPassivePageState { MORE, COMPLETE, FAILED }
internal class MiniPassivePageReceiver(key:ByteArray,private val expected:MiniPassivePath,private val started:Long):AutoCloseable {
    private val secret=key.copyOf()
    private val max=MiniPassiveAuthenticated.HEADER+MiniPassiveAuthenticated.TAG+
        (if(expected==MiniPassivePath.KLINE)MiniPassiveAuthenticated.MAX_KLINE else MiniCaptureBinary.MAX_BYTES)
    private val raw=ByteArray(max)
    private var used=0
    private var index=0
    private var total:Int?=null
    private var last=started
    private var result:MiniPassiveWindow?=null
    var state=MiniPassivePageState.MORE
        private set
    init{require(key.size==32&&started>=0)}
    override fun close(){secret.fill(0);raw.fill(0);result=null;state=MiniPassivePageState.FAILED}
    fun tick(now:Long):Boolean{
        if(state!=MiniPassivePageState.MORE)return false
        if(now<last||now-started>=15000L||now-last>=1000L){close();return false}
        return true
    }
    fun selector():ByteArray?=if(state==MiniPassivePageState.MORE)
        byteArrayOf(0x50,1,index.toByte(),(index ushr 8).toByte()) else null
    fun accept(now:Long,page:ByteArray):MiniPassivePageState{
        fun fail():MiniPassivePageState{close();return state}
        if(!tick(now)||page.size!=20)return fail()
        fun u(i:Int)=page[i].toInt() and 255
        val n=u(4);val final=u(5)
        if(u(0)!=0x50||u(1)!=1||(u(2) or (u(3) shl 8))!=index||
            n !in 1..14||final !in 0..1||(final==0&&n!=14)||
            (6+n until 20).any{u(it)!=0}||n>raw.size-used)return fail()
        page.copyInto(raw,used,6,6+n);used+=n
        if(index==0){
            if(used<MiniPassiveAuthenticated.HEADER)return fail()
            fun b(i:Int)=raw[i].toInt() and 255
            if(b(0)!=0x54||b(1)!=0x50||b(2)!=1||b(3)!=expected.wire||b(4)!=expected.format||b(5)!=0)return fail()
            val len=(b(6) shl 8) or b(7)
            if(len==0)return fail()
            total=MiniPassiveAuthenticated.HEADER+len+MiniPassiveAuthenticated.TAG
            if(total!!>max)return fail()
        }
        val exact=total?:return fail()
        if(used>exact||(final==1)!=(used==exact))return fail()
        index++;last=now
        if(final==1){
            val packet=raw.copyOf(used)
            result=try{MiniPassiveAuthenticated.verify(secret,expected,packet)}finally{
                packet.fill(0);raw.fill(0);secret.fill(0)
            }
            if(result==null)return fail()
            state=MiniPassivePageState.COMPLETE
        }
        return state
    }
    fun take():MiniPassiveWindow?{
        if(state!=MiniPassivePageState.COMPLETE)return null
        return result.also{close()}
    }
}
