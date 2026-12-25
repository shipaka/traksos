package ru.traksos.minidiagnostic

// Derived after scanning. Requested PGN and DM1 source are context, not ECU identity.
internal object J1939SnapshotLog {
    private val signals = MiniJ1939Parameters.signals.associateBy { it.pgn to it.channel }
    private val units by lazy {
        TruckSystem.values().flatMap { MiniParameterCatalog.graphs(it) }
            .flatMap { it.channels }.associate { it.id to it.unit }
    }

    fun useful(reply: CdpJ1939ParameterReply): Boolean =
        reply is CdpJ1939ParameterReply.Data && reply.readings.any { obs ->
            obs.values.values.any { it != null && it.isFinite() }
        }

    fun rows(route: CdpJ1939Route, read: CdpJ1939ParameterRead,
             reply: CdpJ1939ParameterReply?): List<String> = rows(route,read.pgn,reply)
    fun rows(route:CdpJ1939Route,pgn:Int,reply:CdpJ1939ParameterReply?):List<String> {
        val prefix = "ROUTE=${route.name} REQUESTED_PGN=$pgn"
        return when (reply) {
            null -> listOf("$prefix STATUS=NOT_OBSERVED")
            CdpJ1939ParameterReply.Invalid -> listOf("$prefix STATUS=INVALID")
            CdpJ1939ParameterReply.AdapterError -> listOf("$prefix STATUS=ADAPTER_ERROR")
            CdpJ1939ParameterReply.NoData -> listOf("$prefix STATUS=NO_DATA")
            is CdpJ1939ParameterReply.Data -> buildList {
                add("$prefix STATUS=DATA MATCHED=${reply.readings.size} UNMATCHED=${reply.unassociatedSources.size} EMPTY_SEGMENTS=${reply.noDataSegments}")
                for (source in reply.unassociatedSources) {
                    add("$prefix SA=$source STATUS=NO_DM1_MATCH")
                }
                for (obs in reply.readings) {
                    val context = "$prefix SA=${obs.source}"
                    if (obs.pgn != pgn || obs.values.isEmpty()) {
                        add("$context STATUS=INVALID")
                        continue
                    }
                    val values = obs.values.map { (id, value) ->
                        val signal = signals[pgn to id]
                        if (signal == null) "UNKNOWN_FIELD" else {
                            val unit = units[id].orEmpty().filterNot { it.isISOControl() }
                                .replace(' ', '_').take(32).ifEmpty { "?" }
                            val number = value?.takeIf { it.isFinite() }?.toString() ?: "NA"
                            "SPN${signal.spn}=$number[$unit]"
                        }
                    }
                    val quality = if (obs.values.values.any { it != null && it.isFinite() }) "AVAILABLE" else "ALL_UNAVAILABLE"
                    val extra = if (obs.pgn == 61444)
                        " SPN4154=${obs.torqueFraction ?: "NA"}[%] TORQUE_513_PLUS_4154=${obs.preciseTorque ?: "NA"}[%]" else ""
                    add("$context STATUS=CANDIDATE " + values.joinToString(" ") + extra + " QUALITY=$quality")
                }
            }
        }
    }
}
