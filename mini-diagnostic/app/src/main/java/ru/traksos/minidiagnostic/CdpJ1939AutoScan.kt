package ru.traksos.minidiagnostic

// Bounded sequential scan. No guessed routes, writes, silent-mode claim or retries.
internal data class CdpJ1939ScanEntry(val route: CdpJ1939Route, val report: CdpJ1939BenchReport)
internal data class CdpJ1939ScanReport(val entries: List<CdpJ1939ScanEntry>, val complete: Boolean,
    val skipped: List<CdpJ1939Route> = emptyList()) {
    // All selected routes attempted is not a successful diagnostic read.
    val hasEcuData: Boolean get() = entries.any {
        it.report.reference?.results?.get(CdpEmissionRead.DM1) is CdpJ1939Reply.Data
    }
    val hasCompleteEcuData: Boolean get() = entries.any {
        CdpFieldDiagnostic.classify(it.report,it.route).stage in
            setOf(CdpFieldStage.DM1_CODES,CdpFieldStage.DM1_ZERO_RECORD)
    }

    /** The driver may proceed to its next approved step after an explicit
     * no-data marker. Silence on the socket and a valid empty DTC list differ. */
    fun outcome(method:CdpJ1939Connection, confirmedRoutes:Set<CdpJ1939Route>,
                blocks:List<MiniScanBlock>):MiniBenchOutcome {
        if(!complete)return MiniBenchOutcome.FAILED
        if(hasCompleteEcuData)return MiniBenchOutcome.SPP_CONNECTED
        val entry=entries.singleOrNull() ?: return MiniBenchOutcome.FAILED
        return if(skipped.isEmpty() && blocks.isEmpty() && confirmedRoutes.singleOrNull()==entry.route &&
            method.confirmsNoData(entry.report,entry.route)) MiniBenchOutcome.SPP_NO_ECU_DATA
        else MiniBenchOutcome.FAILED
    }
}
internal object CdpJ1939AutoScan {
    fun run(confirmedRoutes: Set<CdpJ1939Route>, active: () -> Boolean,
        exchange: (CdpJ1939Route) -> CdpJ1939BenchReport): CdpJ1939ScanReport {
        return scan(confirmedRoutes,active,false,exchange)
    }

    // On the vehicle keep the operator's selection order and stop testing a
    // pair once DM1 is complete or a framed partial response is safely closed.
    // Never add a route to the confirmed set.
    fun adaptive(confirmedRoutes:Set<CdpJ1939Route>, active:()->Boolean,
        exchange:(CdpJ1939Route)->CdpJ1939BenchReport) = scan(confirmedRoutes,active,true,exchange)

    private fun scan(confirmedRoutes:Set<CdpJ1939Route>, active:()->Boolean, adaptive:Boolean,
        exchange:(CdpJ1939Route)->CdpJ1939BenchReport):CdpJ1939ScanReport {
        require(confirmedRoutes.isNotEmpty())
        val skipped=mutableListOf<CdpJ1939Route>()
        val answered=mutableSetOf<String>()
        val entries = mutableListOf<CdpJ1939ScanEntry>()
        val order=if(adaptive) confirmedRoutes.toList() else CdpJ1939Route.entries.filter { it in confirmedRoutes }
        fun finish(ok:Boolean)=CdpJ1939ScanReport(entries.toList(),ok,skipped.toList())
        for (route in order) {
            if (!active()) return finish(false)
            if(route.pins in answered) {
                skipped.add(route)
                continue
            }
            val report = exchange(route)
            entries.add(CdpJ1939ScanEntry(route,report))
            val ref = report.reference
            val reply = ref?.results?.get(CdpEmissionRead.DM1)
            // Only a fully framed, explicitly rejected init with exact reset
            // and close ACKs can advance to another independently confirmed
            // route. No additional read after rejection, no retry of this route.
            if (report.transportFailure != null || ref == null || !ref.closeConfirmed || !active())
                return finish(false)
            val rejectedCleanly = ref.failure == "INIT_UNCONFIRMED" &&
                ref.results.isEmpty() && ref.parameters.isEmpty() &&
                ref.steps == listOf(
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"),
                    CdpJ1939ReferenceStep(route.initCommand,"!"),
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"))
            if (rejectedCleanly) continue
            // The adapter explicitly declined DM1 after accepting init. Only
            // an exact closed transaction can advance to a different pair.
            // Never retry this pair, send DM2 or count a refusal as zero DTCs.
            if(adaptive && ref.failure=="READ_INVALID_OR_ADAPTER_ERROR" &&
                ref.results==mapOf(CdpEmissionRead.DM1 to CdpJ1939Reply.AdapterError) &&
                ref.parameters.isEmpty() && ref.series.isEmpty() && ref.additional.isEmpty() &&
                ref.fullSummary.isEmpty() && ref.rejectedSources.isEmpty() &&
                ref.steps==listOf(
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"),
                    CdpJ1939ReferenceStep(route.initCommand,"2"),
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.request(CdpEmissionRead.DM1),"!"),
                    CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1"))) {
                answered.add(route.pins)
                continue
            }
            // A fully framed but incomplete DM1 is a local read failure, not
            // a transport failure. Only the exact reset/init/read/close
            // sequence permits moving to another confirmed physical pair.
            // Do not try a different speed on a pair that already responded.
            val partialClosed = adaptive && ref.failure == "DM1_INCOMPLETE" &&
                reply is CdpJ1939Reply.Data && CdpFieldDiagnostic.dm1Issue(reply) != null &&
                ref.results.keys == setOf(CdpEmissionRead.DM1) &&
                ref.parameters.isEmpty() && ref.series.isEmpty() && ref.additional.isEmpty() &&
                ref.rejectedSources.isEmpty() && ref.steps.size == 4 &&
                ref.steps[0] == CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1") &&
                ref.steps[1] == CdpJ1939ReferenceStep(route.initCommand,"2") &&
                ref.steps[2].command == CdpJ1939Envelope.request(CdpEmissionRead.DM1) &&
                ref.steps[2].logicalReply?.let { CdpJ1939Envelope.parseLogical(it) == reply } == true &&
                ref.steps[3] == CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1")
            if (partialClosed) {
                answered.add(route.pins)
                continue
            }
            // An exact refusal of the optional stored-memory read is local
            // to this route. DM1 must be structurally complete, the refusal
            // must be exactly "!", and the same session must close exactly.
            // Any other error, extra operation or missing close stops scanning.
            val storedRefusalClosed = adaptive && ref.failure == "READ_INVALID_OR_ADAPTER_ERROR" &&
                reply is CdpJ1939Reply.Data && CdpFieldDiagnostic.dm1Issue(reply)==null &&
                ref.results.keys == setOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2) &&
                ref.results[CdpEmissionRead.DM2] == CdpJ1939Reply.AdapterError &&
                ref.parameters.isEmpty() && ref.series.isEmpty() && ref.additional.isEmpty() &&
                ref.fullSummary.isEmpty() && ref.rejectedSources.isEmpty() && ref.steps.size==5 &&
                ref.steps[0] == CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1") &&
                ref.steps[1] == CdpJ1939ReferenceStep(route.initCommand,"2") &&
                ref.steps[2].command == CdpJ1939Envelope.request(CdpEmissionRead.DM1) &&
                ref.steps[2].logicalReply?.let { CdpJ1939Envelope.parseLogical(it)==reply }==true &&
                ref.steps[3] == CdpJ1939ReferenceStep(CdpJ1939Envelope.request(CdpEmissionRead.DM2),"!") &&
                ref.steps[4] == CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1")
            if(storedRefusalClosed) {
                answered.add(route.pins)
                continue
            }
            if (ref.failure != null || (reply !is CdpJ1939Reply.Data && reply != CdpJ1939Reply.NoData))
                return finish(false)
            if(adaptive) when(CdpFieldDiagnostic.classify(report,route).stage) {
                CdpFieldStage.DM1_CODES, CdpFieldStage.DM1_ZERO_RECORD -> answered.add(route.pins)
                CdpFieldStage.READ_NO_DATA -> if(reply != CdpJ1939Reply.NoData) return finish(false)
                else -> return finish(false)
            }
        }
        return finish(active())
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
