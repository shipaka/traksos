package ru.traksos.minidiagnostic

import javax.crypto.SecretKey

// Transport-neutral phone endpoint. A future GATT driver must serialize writes,
// deliver only the current connection's frames, and call close on disconnect.
// No permissions or real commands are exposed.
internal class MiniAuthPhoneTransport(id:ByteArray,key:SecretKey,private val started:Long,
    nonce:ByteArray=MiniAdapterAuth.nonce()) {
    enum class Phase { READY, ADAPTER_PROOF, CONFIRM, HEARTBEAT_READY, HEARTBEAT_REPLY, CAPTURE_REPLY, CLOSED }
    private val deviceId=id.copyOf()
    private val attempt=MiniPhoneAuthAttempt(id,key,started,nonce)
    private var pending:MiniPhoneAuthConfirmation?=null
    private var heartbeat:MiniHeartbeatSession?=null
    private var receiver:MiniAuthFrameReceiver?=null
    private var captureKind:MiniCaptureKind?=null
    private val captures=MiniBenchCaptureReview()
    private var last=started
    private var beats=0
    private var captureCount=0
    var phase=Phase.READY
        private set
    fun close(){
        attempt.cancel();pending?.cancel();pending=null;heartbeat?.close();heartbeat=null
        receiver?.cancel();receiver=null;captures.clear();captureKind=null;phase=Phase.CLOSED
    }
    fun tick(now:Long):Boolean {
        if(phase==Phase.CLOSED)return false
        if(now<last||(heartbeat==null&&now-started>=MiniAdapterAuth.TIMEOUT_MS)||
            receiver?.tick(now)==false||heartbeat?.tick(now)==false){close();return false}
        last=now;return true
    }
    private fun expect(kind:MiniAuthMessage,phase:Phase,now:Long){
        receiver=MiniAuthFrameReceiver(kind,now);this.phase=phase
    }
    fun start(now:Long):List<ByteArray>? {
        if(phase!=Phase.READY||!tick(now)){close();return null}
        expect(MiniAuthMessage.ADAPTER_PROOF,Phase.ADAPTER_PROOF,now)
        return MiniAuthBleFraming.encode(MiniAuthMessage.HELLO,deviceId+attempt.challenge())
    }
    // Empty list means no outgoing message yet; null means failure/closed.
    fun receive(now:Long,frame:ByteArray):List<ByteArray>? {
        if(!tick(now))return null
        val r=receiver?:run{close();return null}
        when(r.accept(frame,now)){
            MiniAuthFrameState.FAILED->{close();return null}
            MiniAuthFrameState.MORE->return emptyList()
            MiniAuthFrameState.COMPLETE->Unit
        }
        val body=r.take(now)?:run{close();return null}
        receiver=null
        try {
            return when(phase){
                Phase.ADAPTER_PROOF->{
                    val p=attempt.prepareConfirmation(now,body.copyOfRange(0,16),body.copyOfRange(16,48),body.copyOfRange(48,80))
                        ?:run{close();return null}
                    pending=p
                    expect(MiniAuthMessage.CONFIRM,Phase.CONFIRM,now)
                    MiniAuthBleFraming.encode(MiniAuthMessage.PHONE_PROOF,p.phoneProof())
                }
                Phase.CONFIRM->{
                    val h=pending?.openHeartbeat(now,body)?:run{close();return null}
                    pending=null;heartbeat=h;phase=Phase.HEARTBEAT_READY;emptyList()
                }
                Phase.HEARTBEAT_REPLY->{
                    if(heartbeat?.accept(now,body)!=true||beats>=3){close();return null}
                    beats++
                    phase=Phase.HEARTBEAT_READY;emptyList()
                }
                Phase.CAPTURE_REPLY->{
                    val kind=captureKind?:run{close();return null}
                    if(heartbeat?.acceptCapture(now,kind,body)!=true){close();return null}
                    if(!captures.record(kind,body)){close();return null}
                    captureCount++;captureKind=null;phase=Phase.HEARTBEAT_READY;emptyList()
                }
                else->{close();null}
            }
        }finally{body.fill(0)}
    }
    // Called only by a separate passive connection owner after local fixture
    // approval and isolation. Never called by the existing USB bench GATT plan.
    fun beginPassiveDownload(now:Long,path:MiniPassivePath):MiniPassiveGattPlan?{
        if(phase!=Phase.HEARTBEAT_READY||beats==0||captureCount!=0||!tick(now)){
            close();return null
        }
        val download=heartbeat?.beginPassiveTransfer(now,path)?:run{close();return null}
        close()
        return MiniPassiveGattPlan(download)
    }
    fun finishCaptureReview():MiniBenchCaptureReport? {
        if(phase!=Phase.HEARTBEAT_READY||beats!=3||captureCount!=2)return null
        return captures.finish()
    }
    fun expectCapture(now:Long,kind:MiniCaptureKind):Boolean {
        if(phase!=Phase.HEARTBEAT_READY||!tick(now)){close();return false}
        if(captureCount>=2||beats!=captureCount+1||kind!=(if(captureCount==0)MiniCaptureKind.CAN else MiniCaptureKind.KLINE)){
            close();return false
        }
        captureKind=kind
        expect(if(kind==MiniCaptureKind.CAN)MiniAuthMessage.CAN_CAPTURE else MiniAuthMessage.KLINE_CAPTURE,Phase.CAPTURE_REPLY,now)
        return true
    }
    fun nextHeartbeat(now:Long):List<ByteArray>? {
        if(phase!=Phase.HEARTBEAT_READY||!tick(now)){close();return null}
        if(beats>=3||(captureCount>0&&beats!=captureCount)){close();return null}
        val bytes=heartbeat?.next(now)?:run{close();return null}
        expect(MiniAuthMessage.ADAPTER_HEARTBEAT,Phase.HEARTBEAT_REPLY,now)
        return MiniAuthBleFraming.encode(MiniAuthMessage.PHONE_HEARTBEAT,bytes)
    }
}
