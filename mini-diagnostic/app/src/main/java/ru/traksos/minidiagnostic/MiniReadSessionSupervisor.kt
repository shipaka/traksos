package ru.traksos.minidiagnostic

// Single-threaded, transport-neutral read-only lifecycle. Effects are requests
// to a future verified binding, NOT commands to the vehicle. A binding must
// serialize callbacks, enforce finite I/O deadlines, and acknowledge Close only
// after the old transport and vehicle session have actually been torn down.
internal enum class MiniReadPhase {
    IDLE, OPENING, WAITING_DATA, STREAMING, CLOSING, BACKOFF, EXHAUSTED, BLOCKED
}
internal sealed interface MiniReadEffect {
    data class Open(val token:Long):MiniReadEffect
    data class Close(val token:Long):MiniReadEffect
}
internal class MiniReadSessionSupervisor(
    origin:MiniParameterOrigin,channels:List<MiniChannel>,
    private val openTimeoutMs:Long=15000,
    private val closeTimeoutMs:Long=5000,
    freshnessMs:Long=2500,
    private val stableMs:Long=5000
){
    init { require(openTimeoutMs in 1000..30000 && closeTimeoutMs in 1000..15000 && stableMs in 1000..60000) }
    private val stream=MiniParameterStream(origin,channels,freshnessMs)
    private var streamToken=0L
    private var token=0L
    private var deadline=0L
    private var now=0L
    private var retry=MiniReconnectPolicy()
    private var wantRead=false
    private var stableSince:Long?=null
    var phase=MiniReadPhase.IDLE; private set
    var reason=""; private set
    val attempt:Int get()=retry.attempt

    private fun advance(at:Long):Boolean{
        if(at<now)return false
        now=at
        return true
    }
    private fun open():MiniReadEffect.Open{
        token++
        phase=MiniReadPhase.OPENING
        deadline=now+openTimeoutMs
        stableSince=null
        return MiniReadEffect.Open(token)
    }
    fun start(at:Long):MiniReadEffect.Open?{
        if(!advance(at) || phase !in listOf(MiniReadPhase.IDLE,MiniReadPhase.EXHAUSTED))return null
        wantRead=true
        retry=MiniReconnectPolicy()
        reason=""
        return open()
    }
    fun opened(id:Long,at:Long):Boolean{
        if(id!=token || phase!=MiniReadPhase.OPENING || !advance(at) || now>=deadline)return false
        streamToken=stream.begin(now)
        phase=MiniReadPhase.WAITING_DATA
        return true
    }
    fun receive(id:Long,source:MiniParameterOrigin,at:Long,values:Map<String,Double?>):Boolean{
        if(id!=token || phase !in listOf(MiniReadPhase.WAITING_DATA,MiniReadPhase.STREAMING) || !advance(at))return false
        // A late packet must not silently revive a timed-out generation.
        if(stream.snapshot(now).quality==MiniSampleQuality.DATA_STALE)return false
        if(!stream.receive(streamToken,source,now,values))return false
        if(phase==MiniReadPhase.WAITING_DATA){
            phase=MiniReadPhase.STREAMING
            stableSince=now
            reason=""
        }
        if(stableSince?.let{now-it>=stableMs}==true)retry=MiniReconnectPolicy()
        return true
    }
    private fun close(why:String):MiniReadEffect.Close{
        stream.lost(streamToken)
        phase=MiniReadPhase.CLOSING
        deadline=now+closeTimeoutMs
        reason=why
        stableSince=null
        return MiniReadEffect.Close(token)
    }
    fun failed(id:Long,at:Long,why:String):MiniReadEffect.Close?{
        if(id!=token || phase !in listOf(MiniReadPhase.OPENING,MiniReadPhase.WAITING_DATA,MiniReadPhase.STREAMING) ||
            !advance(at))return null
        return close(why.take(160))
    }
    fun closed(id:Long,at:Long,confirmed:Boolean):Boolean{
        if(id!=token || phase!=MiniReadPhase.CLOSING || !advance(at))return false
        if(!confirmed || now>=deadline){
            phase=MiniReadPhase.BLOCKED
            wantRead=false
            reason="TEARDOWN_UNCONFIRMED"
            return true
        }
        if(!wantRead){phase=MiniReadPhase.IDLE;return true}
        retry=retry.afterFailure(now)
        phase=if(retry.dueMs==null)MiniReadPhase.EXHAUSTED else MiniReadPhase.BACKOFF
        return true
    }
    fun tick(at:Long,health:MiniBluetoothHealth,foreground:Boolean):MiniReadEffect?{
        if(!advance(at))return null
        if(!foreground){
            val effect=stop(now)
            if(phase==MiniReadPhase.CLOSING && now>=deadline){phase=MiniReadPhase.BLOCKED;reason="TEARDOWN_TIMEOUT"}
            return effect
        }
        return when(phase){
            MiniReadPhase.OPENING -> if(health!=MiniBluetoothHealth.READY || now>=deadline)
                close(if(now>=deadline)"OPEN_TIMEOUT" else "BLUETOOTH_UNAVAILABLE") else null
            MiniReadPhase.WAITING_DATA,MiniReadPhase.STREAMING -> when{
                health!=MiniBluetoothHealth.READY -> close("BLUETOOTH_UNAVAILABLE")
                stream.snapshot(now).quality==MiniSampleQuality.DATA_STALE -> close("DATA_TIMEOUT")
                else -> null
            }
            MiniReadPhase.CLOSING -> {
                if(now>=deadline){phase=MiniReadPhase.BLOCKED;wantRead=false;reason="TEARDOWN_TIMEOUT"}
                null
            }
            MiniReadPhase.BACKOFF -> if(wantRead && retry.ready(now,health,true,false,true)){
                retry=retry.begin()
                open()
            }else null
            else -> null
        }
    }
    fun stop(at:Long):MiniReadEffect.Close?{
        if(!advance(at))return null
        wantRead=false
        return when(phase){
            MiniReadPhase.OPENING,MiniReadPhase.WAITING_DATA,MiniReadPhase.STREAMING -> close("USER_STOP")
            MiniReadPhase.BACKOFF,MiniReadPhase.EXHAUSTED -> {phase=MiniReadPhase.IDLE;retry=MiniReconnectPolicy();null}
            else -> null // In-flight close must finish; blocked is intentionally sticky.
        }
    }
    fun snapshot(at:Long):MiniParameterStream.Snapshot = present(stream.snapshot(at))
    fun sample(at:Long):MiniParameterStream.Snapshot = present(stream.sample(at))
    private fun present(s:MiniParameterStream.Snapshot):MiniParameterStream.Snapshot{
        val quality=when(phase){
            MiniReadPhase.OPENING,MiniReadPhase.WAITING_DATA,MiniReadPhase.BACKOFF -> MiniSampleQuality.RECONNECTING
            MiniReadPhase.STREAMING -> s.quality
            MiniReadPhase.CLOSING -> if(reason=="DATA_TIMEOUT")MiniSampleQuality.DATA_STALE else MiniSampleQuality.LINK_LOST
            else -> MiniSampleQuality.LINK_LOST
        }
        return if(quality==MiniSampleQuality.AVAILABLE)s
        else s.copy(quality=quality,values=s.values.mapValues{null},missingChannels=s.values.size)
    }
}
