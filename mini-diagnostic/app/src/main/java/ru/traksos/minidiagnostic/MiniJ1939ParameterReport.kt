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
            samples.filter { sample ->
                val obs=sample.observation
                when(signal.pgn) {
                    65268 -> obs.tireLocation!=null
                    61446,61451 -> obs.axleLocation!=null
                    65216 -> obs.serviceComponent(signal.spn)!=null
                    else -> true
                }
            }.groupBy { sample ->
                val obs=sample.observation
                obs.source to (obs.destination ?: obs.tireLocation ?: obs.axleLocation ?: obs.serviceComponent(signal.spn))
            }.values.map { group ->
            val values=group.mapNotNull{it.observation.values[signal.channel]}
            MiniJ1939ChannelSummary(signal,channels[signal.channel]?.unit.orEmpty(),
                values.size,group.size-values.size,values.minOrNull(),values.maxOrNull(),
                group.last().observation.values[signal.channel],group.first().observation.let {
                    val source=" · SA "+it.source.toString(16).uppercase().padStart(2,'0')
                    when(signal.pgn) {
                        42240,42496,42752,65241 -> source+it.destinationLabel
                        65268 -> source+it.tireLabel
                        61446,61451 -> source+it.axleLabel
                        65216 -> source+" · компонент "+it.serviceComponent(signal.spn)
                        else -> ""
                    } })
            }
        }
    }
    // A missing aggregate means no observed numeric values; a missing latest
    // value is an unavailable field in the last matching observation.
    fun summaryValues(s:MiniJ1939ChannelSummary):String {
        fun show(v:Double?,missing:String)=v?.let{
            (if(s.signal.spn==584 || s.signal.spn==585) String.format(Locale.ROOT,"%.7f",it) else number(it))+" "+s.unit
        }?:missing
        return "Мин: "+show(s.minimum,"нет измеренных значений")+" · Макс: "+show(s.maximum,"нет измеренных значений")+
            " · Последнее: "+show(s.latest,"недоступно в последнем отсчёте поля")
    }
    fun title(channel:String)=channels[channel]?.title?:channel
    fun number(value:Double)=String.format(Locale.ROOT,"%.6f",value)
    private fun quote(value:String)="\""+value.replace("\"","\"\"")+"\""
    // One row per observed signal. Missing values stay empty, not zero or last-known.
    // No synthetic timestamps, ECU identity or live-read claims.
    fun csv(result:MiniJ1939Import):String {
        require(result.error==null&&result.rows.isNotEmpty())
        val signals=MiniJ1939Parameters.signals.associateBy{it.channel}
        val positions=result.rows.any{it.observation.pgn in setOf(65268,61446,61451)}
        val addressed=result.rows.any{it.observation.destination!=null}
        val service=result.rows.any{it.observation.pgn==65216}
        return buildString{
            append('\uFEFF')
            append("origin;capture_time_ms;source_address;pgn;spn;channel;unit;quality;value")
            if(positions)append(";axle;position")
            if(service)append(";service_component")
            if(addressed)append(";destination_address")
            append("\r\n")
            result.rows.forEach{row->
                row.observation.values.forEach{(id,value)->
                    val signal=signals.getValue(id)
                    append(listOf("OFFLINE_CAN",row.timeMs.toString(),row.observation.source.toString(),
                        row.observation.pgn.toString(),signal.spn.toString(),id,channels[id]?.unit.orEmpty(),
                        if(value==null)"UNAVAILABLE" else "OBSERVED",value?.let { if(signal.spn==584 || signal.spn==585) String.format(Locale.ROOT,"%.7f",it) else number(it) }.orEmpty())
                        .joinToString(";"){quote(it)})
                    if(positions){
                        val loc=row.observation.tireLocation ?: row.observation.axleLocation
                        append(';').append(loc?.let{(it ushr 4)+1}?.toString().orEmpty())
                        append(';').append(loc?.let{(it and 15)+1}?.toString().orEmpty())
                    }
                    if(service)append(';').append(row.observation.serviceComponent(signal.spn)?.toString().orEmpty())
                    if(addressed)append(';').append(row.observation.destination?.toString().orEmpty())
                    append("\r\n")
                }
            }
        }
    }
}
