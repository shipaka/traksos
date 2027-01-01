package ru.traksos.minidiagnostic

/** A change of method always needs explicit approval for ISO CAN searches on
 * 6/14. A completed DM1 with zero codes is a result, never a reason to retry. */
internal enum class CdpJ1939Connection(val label:String) {
    DIRECT("Способ 1 · прямое подключение"),
    EOBD("Способ 2 · поиск через Autocom"),
    AUTO("Сначала прямое, затем поиск при необходимости");

    val usesSearch get() = this != DIRECT

    enum class Reason(val text:String) {
        REFUSED("Autocom отклонил прямое подключение"),
        NO_DATA("Прямое подключение прошло, данных DM1 нет")
    }

    /** At most two attempts on the same connection. No fallback on a timeout,
     * a failed DM1 command, partial data, ambiguous frames or an uncertain close. */
    fun run(route:CdpJ1939Route, ready:()->Boolean, switching:(Reason)->Unit,
            attempt:(useSearch:Boolean)->CdpJ1939BenchReport):CdpJ1939BenchReport {
        require(!usesSearch || route == CdpJ1939Route.CAN_6_14_250)
        val first=attempt(this == EOBD)
        if(this != AUTO) return first
        val reason=reason(first,route) ?: return first
        if(!ready()) return first
        switching(reason)
        return attempt(true)
    }

    // Share the exact direct transcript check without enabling a method switch.
    fun confirmsNoData(report:CdpJ1939BenchReport,route:CdpJ1939Route):Boolean =
        this==DIRECT && reason(report,route)==Reason.NO_DATA

    private fun reason(first:CdpJ1939BenchReport,route:CdpJ1939Route):Reason? {
        val ref=first.reference ?: return null
        if(first.transportFailure!=null || PhoneAdapterCheck.from(first.identity)!=PhoneAdapterCheck.MATCH ||
            !ref.closeConfirmed || ref.parameters.isNotEmpty() || ref.additional.isNotEmpty() ||
            ref.series.isNotEmpty() || ref.pairedSamples.isNotEmpty() || ref.fullSummary.isNotEmpty() ||
            ref.rejectedSources.isNotEmpty() || ref.identityBySource.isNotEmpty() ||
            ref.otherIdentities.isNotEmpty()) return null
        val reset=CdpJ1939ReferenceStep(CdpJ1939Envelope.RESET_OR_CLOSE,"1")
        val request=CdpJ1939Envelope.request(CdpEmissionRead.DM1)
        return when {
            ref.failure=="INIT_UNCONFIRMED" && ref.results.isEmpty() &&
                ref.steps==listOf(reset,CdpJ1939ReferenceStep(route.initCommand,"!"),reset) ->
                Reason.REFUSED
            ref.failure==null && ref.results==mapOf(CdpEmissionRead.DM1 to CdpJ1939Reply.NoData) &&
                ref.steps==listOf(reset,CdpJ1939ReferenceStep(route.initCommand,"2"),
                    CdpJ1939ReferenceStep(request,"#"),reset) -> Reason.NO_DATA
            else -> null
        }
    }

    companion object {
        const val WAIT_MS=12_000L
    }
}
