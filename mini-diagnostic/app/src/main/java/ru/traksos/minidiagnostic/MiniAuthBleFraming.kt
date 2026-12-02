package ru.traksos.minidiagnostic

// Fixed-length auth messages only, sized for the default ATT payload (20 bytes).
// Framing is not authentication; the assembled messages still require HMAC checks.
internal enum class MiniAuthMessage(val wire:Int,val size:Int) {
    HELLO(1,48), ADAPTER_PROOF(2,80), PHONE_PROOF(3,32), CONFIRM(4,32),
    PHONE_HEARTBEAT(5,39), ADAPTER_HEARTBEAT(6,39), CAN_CAPTURE(7,MiniAuthenticatedCapture.HEADER+MiniCaptureBinary.HEADER+8*MiniCanEnvelope.SIZE+MiniAuthenticatedCapture.TAG),
    KLINE_CAPTURE(8,MiniAuthenticatedCapture.HEADER+8+MiniBleKline.SAMPLE.length+MiniAuthenticatedCapture.TAG)
}
internal object MiniAuthBleFraming {
    const val SIZE=20
    const val PAYLOAD=16
    fun count(kind:MiniAuthMessage)=(kind.size+PAYLOAD-1)/PAYLOAD
    fun encode(kind:MiniAuthMessage,body:ByteArray):List<ByteArray> {
        require(body.size==kind.size)
        return (0 until count(kind)).map{index->
            val offset=index*PAYLOAD
            val n=minOf(PAYLOAD,body.size-offset)
            ByteArray(SIZE).apply {
                this[0]=0x41;this[1]=1;this[2]=kind.wire.toByte();this[3]=index.toByte()
                body.copyInto(this,4,offset,offset+n)
            }
        }
    }
}
internal enum class MiniAuthFrameState { MORE, COMPLETE, FAILED }
internal class MiniAuthFrameReceiver(private val kind:MiniAuthMessage,private val started:Long) {
    private val body=ByteArray(kind.size)
    private var index=0
    private var last=started
    var state=MiniAuthFrameState.MORE
        private set
    init {require(started>=0)}
    fun cancel(){body.fill(0);state=MiniAuthFrameState.FAILED}
    fun tick(now:Long):Boolean {
        if(state==MiniAuthFrameState.FAILED)return false
        if(now<last||now-started>=2000L||now-last>=500L){cancel();return false}
        return true
    }
    fun accept(frame:ByteArray,now:Long):MiniAuthFrameState {
        if(state!=MiniAuthFrameState.MORE||!tick(now)||frame.size!=MiniAuthBleFraming.SIZE){
            cancel();return state
        }
        val offset=index*MiniAuthBleFraming.PAYLOAD
        val n=minOf(MiniAuthBleFraming.PAYLOAD,kind.size-offset)
        if(frame[0]!=0x41.toByte()||frame[1]!=1.toByte()||frame[2]!=kind.wire.toByte()||
            frame[3]!=index.toByte()||(4+n until frame.size).any{frame[it]!=0.toByte()}){
            cancel();return state
        }
        frame.copyInto(body,offset,4,4+n)
        index++;last=now
        if(index==MiniAuthBleFraming.count(kind))state=MiniAuthFrameState.COMPLETE
        return state
    }
    // Consume once; late, duplicate or interrupted assemblies cannot be reused.
    fun take(now:Long):ByteArray? {
        if(state!=MiniAuthFrameState.COMPLETE||!tick(now)){cancel();return null}
        return body.copyOf().also{cancel()}
    }
}
