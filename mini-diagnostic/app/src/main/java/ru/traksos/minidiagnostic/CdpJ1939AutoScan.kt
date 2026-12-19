package ru.traksos.minidiagnostic

// Bounded sequential scan. No guessed routes, writes, silent-mode claim or retries.
internal data class CdpJ1939ScanEntry(val route: CdpJ1939Route, val report: CdpJ1939BenchReport)
internal data class CdpJ1939ScanReport(val entries: List<CdpJ1939ScanEntry>, val complete: Boolean) {
    // All selected routes attempted is not a successful diagnostic read.
    val hasEcuData: Boolean get() = entries.any {
        it.report.reference?.results?.get(CdpEmissionRead.DM1) is CdpJ1939Reply.Data
    }
}
internal object CdpJ1939AutoScan {
    fun run(confirmedRoutes: Set<CdpJ1939Route>, active: () -> Boolean,
        exchange: (CdpJ1939Route) -> CdpJ1939BenchReport): CdpJ1939ScanReport {
        require(confirmedRoutes.isNotEmpty())
        val entries = mutableListOf<CdpJ1939ScanEntry>()
        for (route in CdpJ1939Route.entries.filter { it in confirmedRoutes }) {
            if (!active()) return CdpJ1939ScanReport(entries.toList(),false)
            val report = exchange(route)
            entries.add(CdpJ1939ScanEntry(route,report))
            val ref = report.reference
            val reply = ref?.results?.get(CdpEmissionRead.DM1)
            // Only a fully framed, explicitly rejected init with exact reset
            // and close ACKs can advance to another independently confirmed
            // route. No additional read after rejection, no retry of this route.
            if (report.transportFailure != null || ref == null || !ref.closeConfirmed || !active())
                return CdpJ1939ScanReport(entries.toList(),false)
            val rejectedCleanly = ref.failure == "INIT_UNCONFIRMED" &&
                ref.results.isEmpty() && ref.parameters.isEmpty() &&
                ref.steps == listOf(
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"),
                    CdpJ1939ReferenceStep(route.initCommand,"!"),
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"))
            if (rejectedCleanly) continue
            if (ref.failure != null || (reply !is CdpJ1939Reply.Data && reply != CdpJ1939Reply.NoData))
                return CdpJ1939ScanReport(entries.toList(),false)
        }
        return CdpJ1939ScanReport(entries.toList(),active())
    }
}

/** One address can occur on different buses. Count route/source observations, not vehicles. */
internal fun CdpJ1939ScanReport.overview():String {
    val outcomes=entries.map { CdpFieldDiagnostic.classify(it.report,it.route) }
    val answered=outcomes.count { it.ecuCount>0 }
    val partial=outcomes.count { it.stage==CdpFieldStage.DM1_PARTIAL }
    val rejected=outcomes.count { it.stage==CdpFieldStage.INIT_REJECTED }
    return listOf(
        "Маршрутов с ответом DM1 · $answered",
        "Из них с неполными данными · $partial",
        "Отказов при открытии · $rejected",
        "Остальных без данных DM1 · "+(entries.size-answered-rejected)
    ).joinToString("\n")
}
