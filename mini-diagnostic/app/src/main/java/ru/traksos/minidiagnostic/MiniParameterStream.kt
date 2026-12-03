package ru.traksos.minidiagnostic

// Transport-neutral watchdog. All times are monotonic phone observation times.
// One stream belongs to one source and set of channel IDs. A new connection
// epoch invalidates every old callback and cached value. No transport I/O.
internal class MiniParameterStream(
    val origin:MiniParameterOrigin,
    channels:List<MiniChannel>,
    private val timeoutMs:Long=2500
){
    init {
        require(channels.isNotEmpty() && channels.size<=64)
        require(channels.map{it.id}.distinct().size==channels.size)
        require(timeoutMs in 1000..10000)
    }
    private val ids=channels.map{it.id}.toSet()
    private data class Reading(val value:Double,val timeMs:Long)
    private val readings=mutableMapOf<String,Reading>()
    private var epoch=0L
    private var startedAt:Long?=null
    private var lastPacket:Long?=null
    private var disconnected=true
    private var lastTick:Long?=null

    data class Snapshot(val quality:MiniSampleQuality,val values:Map<String,Double?>,
        val lastPacketAgeMs:Long?,val missingChannels:Int)

    fun begin(nowMs:Long):Long {
        require(nowMs>=0)
        epoch++
        startedAt=nowMs
        lastPacket=null
        lastTick=null
        readings.clear()
        disconnected=false
        return epoch
    }
    fun lost(token:Long):Boolean{
        if(token!=epoch || disconnected)return false
        disconnected=true
        readings.clear()
        return true
    }
    // A valid update is tied to the currently opened generation. Adapter ACKs
    // or a repeated callback are not parameter updates. Partial packets allowed.
    fun receive(token:Long,source:MiniParameterOrigin,observedMs:Long,
        values:Map<String,Double?>):Boolean{
        if(token!=epoch || disconnected || source!=origin)return false
        val start=startedAt?:return false
        if(observedMs<start || lastPacket?.let{observedMs<=it}==true ||
            lastTick?.let{observedMs<it}==true)return false
        val known=values.filterKeys{it in ids}
        if(known.isEmpty())return false
        known.forEach{(id,value)->
            if(value!=null && value.isFinite())readings[id]=Reading(value,observedMs)
            else readings.remove(id)
        }
        // Only a packet containing a finite parameter establishes data flow.
        if(known.values.none{it!=null && it.isFinite()})return false
        lastPacket=observedMs
        return true
    }
    fun snapshot(nowMs:Long):Snapshot{
        require(nowMs>=0)
        val start=startedAt
        val last=lastPacket
        val age=last?.let{(nowMs-it).takeIf{a->a>=0}}
        val quality=when{
            disconnected -> MiniSampleQuality.LINK_LOST
            start==null || nowMs<start -> MiniSampleQuality.RECONNECTING
            last==null && nowMs-start<timeoutMs -> MiniSampleQuality.RECONNECTING
            age==null || age>=timeoutMs -> MiniSampleQuality.DATA_STALE
            else -> MiniSampleQuality.AVAILABLE
        }
        val values=ids.associateWith{id->
            if(quality==MiniSampleQuality.AVAILABLE)
                readings[id]?.takeIf{nowMs>=it.timeMs && nowMs-it.timeMs<timeoutMs}?.value
            else null
        }
        return Snapshot(quality,values,age,values.values.count{it==null})
    }
    // Recording consumes each observed channel at most once; a cached value
    // must not masquerade as a newly measured point on the next second.
    fun sample(nowMs:Long):Snapshot{
        val state=snapshot(nowMs)
        val previous=lastTick
        if(previous!=null && nowMs<=previous)
            return state.copy(values=ids.associateWith{null},missingChannels=ids.size)
        lastTick=nowMs
        val values=state.values.mapValues{(id,value)->
            if(previous==null || (readings[id]?.timeMs?:Long.MIN_VALUE)>previous)value else null
        }
        return state.copy(values=values,missingChannels=values.values.count{it==null})
    }
}
