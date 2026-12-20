package ru.traksos.minidiagnostic

import java.util.Locale

internal data class MiniJ1939ChannelSummary(
    val signal:MiniJ1939Signal,val unit:String,val available:Int,val unavailable:Int,
    val minimum:Double?,val maximum:Double?,val latest:Double?,val position:String=""
)

// Summaries describe observed capture values, not manufacturer operating limits.
internal object MiniJ1939ParameterReport {
    private val channels by lazy {
        TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id}
    }
    fun summarize(result:MiniJ1939Import):List<MiniJ1939ChannelSummary> {
        if(result.error!=null)return emptyList()
        return MiniJ1939Parameters.signals.flatMap{signal->
            val samples=result.rows.filter{it.observation.pgn==signal.pgn &&
                it.observation.values.containsKey(signal.channel)}
            // Unknown positions stay in the frame history and CSV, never in per-wheel statistics.
            samples.filter { signal.pgn!=65268 || it.observation.tireLocation!=null }
                .groupBy { it.observation.source to it.observation.tireLocation }.values.map { group ->
            val values=group.mapNotNull{it.observation.values[signal.channel]}
            MiniJ1939ChannelSummary(signal,channels[signal.channel]?.unit.orEmpty(),
                values.size,group.size-values.size,values.minOrNull(),values.maxOrNull(),
                group.last().observation.values[signal.channel],group.first().observation.let {
                    if(signal.pgn==65268)" · SA "+it.source.toString(16).uppercase().padStart(2,'0')+it.tireLabel else "" })
            }
        }
    }
    fun title(channel:String)=channels[channel]?.title?:channel
    fun number(value:Double)=String.format(Locale.ROOT,"%.6f",value)
    private fun quote(value:String)="\""+value.replace("\"","\"\"")+"\""
    // One row per observed signal. Missing values stay empty, not zero or last-known.
    // No synthetic timestamps, ECU identity or live-read claims.
    fun csv(result:MiniJ1939Import):String {
        require(result.error==null&&result.rows.isNotEmpty())
        val signals=MiniJ1939Parameters.signals.associateBy{it.channel}
        val tires=result.rows.any{it.observation.pgn==65268}
        return buildString{
            append('\uFEFF')
            append("origin;capture_time_ms;source_address;pgn;spn;channel;unit;quality;value")
            if(tires)append(";axle;position")
            append("\r\n")
            result.rows.forEach{row->
                row.observation.values.forEach{(id,value)->
                    val signal=signals.getValue(id)
                    append(listOf("OFFLINE_CAN",row.timeMs.toString(),row.observation.source.toString(),
                        row.observation.pgn.toString(),signal.spn.toString(),id,channels[id]?.unit.orEmpty(),
                        if(value==null)"UNAVAILABLE" else "OBSERVED",value?.let(::number).orEmpty())
                        .joinToString(";"){quote(it)})
                    if(tires){
                        val loc=row.observation.tireLocation
                        append(';').append(loc?.let{(it ushr 4)+1}?.toString().orEmpty())
                        append(';').append(loc?.let{(it and 15)+1}?.toString().orEmpty())
                    }
                    append("\r\n")
                }
            }
        }
    }
}
