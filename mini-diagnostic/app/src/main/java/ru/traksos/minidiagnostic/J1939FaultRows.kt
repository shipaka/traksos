package ru.traksos.minidiagnostic

/** Keep wire order, including repeated sources and repeated DTCs. */
internal fun j1939FaultRows(read: CdpEmissionRead, reply: CdpJ1939Reply.Data): List<String> = buildList {
    for (ecu in reply.ecus) {
        val address = ecu.source.toString(16).uppercase().padStart(2, '0')
        add("ЭБУ 0x$address · записей ${ecu.codes.size} · неразобранных ${ecu.unresolvedRecords}")
        J1939ExtraFields.lampSummary(read.pgn, ecu.bytes)?.let { add(it) }
        for (code in ecu.codes) {
            val count = code.occurrences?.toString() ?: "?"
            add("SPN ${code.spn} FMI ${code.fmi} OC $count (кандидат)")
        }
    }
}
