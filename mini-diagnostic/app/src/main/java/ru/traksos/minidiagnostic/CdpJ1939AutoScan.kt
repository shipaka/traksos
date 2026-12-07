package ru.traksos.minidiagnostic

// Bounded sequential scan. No guessed routes, writes, silent-mode claim or retries.
internal data class CdpJ1939ScanEntry(val route: CdpJ1939Route, val report: CdpJ1939BenchReport)
internal data class CdpJ1939ScanReport(val entries: List<CdpJ1939ScanEntry>, val complete: Boolean)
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
            // A valid no-data reply is not a transport timeout. Never advance
            // after uncertain teardown, malformed reply or cancelled transport.
            if (report.transportFailure != null || ref == null || ref.failure != null ||
                !ref.closeConfirmed || (reply !is CdpJ1939Reply.Data && reply != CdpJ1939Reply.NoData))
                return CdpJ1939ScanReport(entries.toList(),false)
        }
        return CdpJ1939ScanReport(entries.toList(),active())
    }
}
