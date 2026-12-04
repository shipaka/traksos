package ru.traksos.minidiagnostic

import java.util.Locale

internal data class MiniJ1939ChannelSummary(
    val signal:MiniJ1939Signal,val unit:String,val available:Int,val unavailable:Int,
    val minimum:Double?,val maximum:Double?,val latest:Double?
)

// Summaries describe observed capture values, not manufacturer operating limits.
internal object MiniJ1939ParameterReport {
    private val channels by lazy {
        TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id}
    }
    fun summarize(result:MiniJ1939Import):List<MiniJ1939ChannelSummary> {
        if(result.error!=null)return emptyList()
        return MiniJ1939Parameters.signals.mapNotNull{signal->
            val samples=result.rows.filter{it.observation.pgn==signal.pgn &&
                it.observation.values.containsKey(signal.channel)}
            if(samples.isEmpty())return@mapNotNull null
            val values=samples.mapNotNull{it.observation.values[signal.channel]}
            MiniJ1939ChannelSummary(signal,channels[signal.channel]?.unit.orEmpty(),
                values.size,samples.size-values.size,values.minOrNull(),values.maxOrNull(),
                samples.last().observation.values[signal.channel])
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
        return buildString{
            append('\uFEFF')
            append("origin;capture_time_ms;source_address;pgn;spn;channel;unit;quality;value\r\n")
            result.rows.forEach{row->
                row.observation.values.forEach{(id,value)->
                    val signal=signals.getValue(id)
                    append(listOf("OFFLINE_CAN",row.timeMs.toString(),row.observation.source.toString(),
                        row.observation.pgn.toString(),signal.spn.toString(),id,channels[id]?.unit.orEmpty(),
                        if(value==null)"UNAVAILABLE" else "OBSERVED",value?.let(::number).orEmpty())
                        .joinToString(";"){quote(it)}).append("\r\n")
                }
            }
        }
    }
}
