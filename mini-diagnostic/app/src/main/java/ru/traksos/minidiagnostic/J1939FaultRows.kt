package ru.traksos.minidiagnostic

private fun saLabel(source: Int) = "0x" + source.toString(16).uppercase().padStart(2, '0')

// Compare only replies from the same route and attempt. Neither missing SA nor
// a missing DM2 response can establish an empty fault memory.
internal fun j1939SourceCoverage(dm1: CdpJ1939Reply?, dm2: CdpJ1939Reply?): List<String> {
    fun sources(reply: CdpJ1939Reply?) =
        (reply as? CdpJ1939Reply.Data)?.ecus?.map { it.source }?.toSet().orEmpty()
    val active = sources(dm1)
    val stored = sources(dm2)
    if (active == stored) return emptyList()
    return buildList {
        fun missing(read: String, addresses: Set<Int>) {
            if (addresses.isEmpty()) return
            add("Для $read нет данных от SA " + addresses.joinToString { saLabel(it) })
        }
        missing("DM2", active - stored)
        missing("DM1", stored - active)
        add("По отсутствующему ответу нельзя судить о наличии ошибок.")
    }
}

/** Complete list of one source, not a verdict on every ECU or a closed session. */
internal fun j1939CompleteSourceList(ecu:CdpJ1939EcuReply, read:CdpEmissionRead=CdpEmissionRead.DM1):Boolean =
    ecu.unresolvedRecords==0 && CdpFieldDiagnostic.completeRecords(ecu, read)

/** Keep wire order, including repeated sources and repeated DTCs. */
internal fun j1939FaultRows(read: CdpEmissionRead, reply: CdpJ1939Reply.Data,
                            sessionComplete: Boolean = true): List<String> = buildList {
    for (ecu in reply.ecus) {
        val complete = j1939CompleteSourceList(ecu, read)
        val state = when {
            ecu.codes.isNotEmpty() -> "распознано кодов ${ecu.codes.size}" +
                (if (complete) "" else " · список неполный") +
                (if (sessionComplete) "" else " · сеанс не подтверждён")
            !complete -> "неполный ответ · отсутствие ошибок не подтверждено"
            !sessionComplete -> "сеанс прерван · отсутствие ошибок не подтверждено"
            read == CdpEmissionRead.DM1 -> "явная нулевая запись активных ошибок"
            else -> "явная нулевая запись ранее активных ошибок"
        }
        val unknown = if (ecu.unresolvedRecords > 0) " · неразобранных ${ecu.unresolvedRecords}" else ""
        add("ЭБУ ${saLabel(ecu.source)} · $state$unknown")
        J1939ExtraFields.lampSummary(read.pgn, ecu.bytes)?.let { add(it) }
        for (code in ecu.codes) {
            val count = code.occurrences?.toString() ?: "?"
            add("SPN ${code.spn} FMI ${code.fmi} OC $count (кандидат)")
            // Same generic dictionary as the live block cards. Keep the
            // exact raw candidate line for reports/history and wire order.
            // No manufacturer attribution or cause is inferred from SA.
            val help=MiniFaultPresentation.j1939(code.spn,code.fmi)
            add("Справка SPN/FMI (не диагноз): ${help.title} · ${help.meaning}")
        }
    }
}
