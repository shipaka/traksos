package ru.traksos.minidiagnostic

// Exactly one GATT operation outstanding. No general characteristic access.
internal sealed interface MiniAuthGattOp {
    data class Write(val target:Target,val bytes:ByteArray):MiniAuthGattOp
    data object ReadPage:MiniAuthGattOp
    enum class Target { INPUT, SELECT }
}
internal class MiniAuthGattPlan(private val transport:MiniAuthPhoneTransport,private val includeCaptures:Boolean=false,private val passiveBench:Boolean=false) {
    private var outgoing=emptyList<ByteArray>()
    private var writeIndex=0
    private var pullKind:MiniAuthMessage?=null
    private var pullIndex=0
    private var pending:MiniAuthGattOp?=null
    private var beats=0
    private var captures=0
    var report:MiniBenchCaptureReport?=null
        private set
    var failed=false
        private set
    init{require(!passiveBench||!includeCaptures)}
    val readyForDownload get()=passiveBench&&beats==1&&pending==null&&transport.phase==MiniAuthPhoneTransport.Phase.HEARTBEAT_READY&&!failed
    fun beginDownload(now:Long):MiniPassiveGattPlan?{
        if(!readyForDownload||!tick(now)){fail();return null}
        return transport.beginPassiveDownload(now,MiniPassivePath.KLINE).also{if(it==null)fail()}
    }
    val complete get()=!passiveBench&&beats==3&&(!includeCaptures||(captures==2&&report!=null))&&!failed
    fun close(){transport.close();outgoing.forEach{it.fill(0)};outgoing=emptyList();pending=null;pullKind=null}
    private fun fail():MiniAuthGattOp?{failed=true;report=null;close();return null}
    fun tick(now:Long):Boolean{
        if(failed)return false
        if(complete)return true
        if(!transport.tick(now)){fail();return false}
        return true
    }
    private fun emit(op:MiniAuthGattOp):MiniAuthGattOp{pending=op;return op}
    private fun send(frames:List<ByteArray>,expected:MiniAuthMessage):MiniAuthGattOp?{
        if(frames.isEmpty()||pending!=null)return fail()
        outgoing=frames;writeIndex=0;pullKind=expected;pullIndex=0
        return emit(MiniAuthGattOp.Write(MiniAuthGattOp.Target.INPUT,outgoing.first()))
    }
    fun begin(now:Long):MiniAuthGattOp?{
        if(pending!=null||transport.phase!=MiniAuthPhoneTransport.Phase.READY)return fail()
        return send(transport.start(now)?:return fail(),MiniAuthMessage.ADAPTER_PROOF)
    }
    fun writeDone(now:Long,target:MiniAuthGattOp.Target):MiniAuthGattOp?{
        if(!tick(now))return null
        val op=pending as? MiniAuthGattOp.Write?:return fail()
        if(op.target!=target)return fail()
        pending=null
        if(target==MiniAuthGattOp.Target.SELECT)return emit(MiniAuthGattOp.ReadPage)
        writeIndex++
        if(writeIndex<outgoing.size)return emit(MiniAuthGattOp.Write(target,outgoing[writeIndex]))
        outgoing.forEach{it.fill(0)};outgoing=emptyList()
        return select()
    }
    private fun select():MiniAuthGattOp?{
        val k=pullKind?:return fail()
        return emit(MiniAuthGattOp.Write(MiniAuthGattOp.Target.SELECT,byteArrayOf(k.wire.toByte(),pullIndex.toByte())))
    }
    fun readDone(now:Long,bytes:ByteArray):MiniAuthGattOp?{
        if(!tick(now))return null
        if(pending!=MiniAuthGattOp.ReadPage)return fail()
        pending=null
        val k=pullKind?:return fail()
        val out=transport.receive(now,bytes)?:return fail()
        pullIndex++
        if(pullIndex<MiniAuthBleFraming.count(k)){
            if(out.isNotEmpty())return fail()
            return select()
        }
        pullKind=null
        return when(k){
            MiniAuthMessage.ADAPTER_PROOF->send(out,MiniAuthMessage.CONFIRM)
            MiniAuthMessage.CONFIRM,MiniAuthMessage.ADAPTER_HEARTBEAT->{
                if(out.isNotEmpty()||transport.phase!=MiniAuthPhoneTransport.Phase.HEARTBEAT_READY)return fail()
                if(k==MiniAuthMessage.ADAPTER_HEARTBEAT)beats++
                if(passiveBench&&k==MiniAuthMessage.ADAPTER_HEARTBEAT&&beats==1)return null
                if(includeCaptures&&k==MiniAuthMessage.ADAPTER_HEARTBEAT&&beats in 1..2){
                    val kind=if(beats==1)MiniCaptureKind.CAN else MiniCaptureKind.KLINE
                    if(!transport.expectCapture(now,kind))return fail()
                    pullKind=if(kind==MiniCaptureKind.CAN)MiniAuthMessage.CAN_CAPTURE else MiniAuthMessage.KLINE_CAPTURE
                    pullIndex=0;select()
                }
                else if(beats==3){
                    if(includeCaptures){
                        if(captures!=2)return fail()
                        report=transport.finishCaptureReview()?:return fail()
                    }
                    close();null
                }
                else send(transport.nextHeartbeat(now)?:return fail(),MiniAuthMessage.ADAPTER_HEARTBEAT)
            }
            MiniAuthMessage.CAN_CAPTURE,MiniAuthMessage.KLINE_CAPTURE->{
                if(!includeCaptures||out.isNotEmpty()||transport.phase!=MiniAuthPhoneTransport.Phase.HEARTBEAT_READY||
                    (k==MiniAuthMessage.CAN_CAPTURE&&captures!=0)||(k==MiniAuthMessage.KLINE_CAPTURE&&captures!=1))return fail()
                captures++
                send(transport.nextHeartbeat(now)?:return fail(),MiniAuthMessage.ADAPTER_HEARTBEAT)
            }
            else->fail()
        }
    }
}
