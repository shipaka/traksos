package ru.traksos.minidiagnostic

// Driver-independent active scan orchestration. The production catalogue
// must be code-reviewed from verified electrical and native VCI evidence.
// No UI-provided pin numbers, arbitrary addresses, or raw command strings.
internal data class KwpConnectionKey(val adapter: String, val firmware: String,
    val boardRevision: String, val cableId: String, val nominalVoltage: Int)
internal data class KwpApprovedRoute(val id: String, val connection: KwpConnectionKey,
    val vehiclePin: Int, val cdpPin: Int, val evidenceId: String)
internal data class KwpApprovedTarget(val id: String, val route: KwpApprovedRoute,
    val profile: KwpReadProfile, val nativeBindingId: String)
// Connection-scoped electrical proof from a trusted source, not a user-entered
// pin or a voltage-only guess. Must refer to the current vehicle connector.
internal data class KwpVehicleLineEvidence(val connection: KwpConnectionKey,
    val routeId: String, val vehiclePin: Int, val cdpPin: Int, val evidenceId: String)
internal enum class KwpScanStop { NO_VERIFIED_PROFILE, NO_VERIFIED_VEHICLE_LINE, INVALID_CATALOG, CANCELLED,
    PORT_UNAVAILABLE, SESSION_UNCERTAIN, COMPLETED }
internal data class KwpScanEntry(val id: String, val routeId: String, val report: KwpReadReport)
internal data class KwpScanResult(val stop: KwpScanStop, val entries: List<KwpScanEntry>) {
    val hasMatchedReadReply: Boolean get() = entries.any {
        it.report.state == KwpReadState.READ_REPLY && it.report.closeConfirmed
    }
}
// Planning output is deliberately split. A deferred target is a manual
// investigation item, not permission to open a port or try an alternative pin.
internal data class KwpScanPartition(val automatic:List<KwpApprovedTarget>,
    val deferred:List<String>,val blocked:KwpScanStop?)
internal data class KwpPartitionedResult(val scan:KwpScanResult,val deferred:List<String>)
internal object KwpSafeAutoScan {
    // Limit per invocation, never an exhaustive 0..255 address sweep.
    const val MAX_TARGETS = 8
    private fun validKey(k: KwpConnectionKey): Boolean =
        k.adapter == "CDP+" && k.firmware in setOf("3200","3201") &&
            k.boardRevision.isNotBlank() && k.cableId.isNotBlank() &&
            k.nominalVoltage in setOf(12,24)
    private fun validTarget(t: KwpApprovedTarget): Boolean =
        t.id.isNotBlank() && t.route.id.isNotBlank() && t.route.evidenceId.isNotBlank() &&
            t.nativeBindingId.isNotBlank() && t.route.vehiclePin in 1..64 &&
            t.route.cdpPin in 1..15 && t.route.cdpPin !in setOf(4,5) &&
            validKey(t.route.connection)

    // Validate the entire matching catalogue before partitioning. An unsafe or
    // conflicting mapping is not made safe by omitting one of its rows.
    fun partition(connection:KwpConnectionKey,approved:List<KwpApprovedTarget>,
        verifiedLines:Set<KwpVehicleLineEvidence>):KwpScanPartition {
        fun blocked(reason:KwpScanStop)=KwpScanPartition(emptyList(),emptyList(),reason)
        if (!validKey(connection)) return blocked(KwpScanStop.NO_VERIFIED_PROFILE)
        val targets=approved.filter { it.route.connection==connection }
        if (targets.isEmpty()) return blocked(KwpScanStop.NO_VERIFIED_PROFILE)
        if (targets.size > MAX_TARGETS || targets.any { !validTarget(it) } ||
            targets.map { it.id }.distinct().size != targets.size ||
            targets.map { Triple(it.route.id,it.profile.ecu,it.profile.init) }.distinct().size != targets.size ||
            targets.groupBy { it.route.id }.values.any { group -> group.map { it.route }.distinct().size != 1 } ||
            targets.groupBy { it.route.cdpPin }.values.any { group ->
                group.map { it.route.vehiclePin }.distinct().size != 1
            } ||
            targets.groupBy { it.route.vehiclePin }.values.any { group ->
                group.map { it.route.cdpPin }.distinct().size != 1
            }) return blocked(KwpScanStop.INVALID_CATALOG)
        val (automatic,deferred)=targets.partition { t ->
            val route=t.route
            KwpVehicleLineEvidence(connection,route.id,route.vehiclePin,route.cdpPin,route.evidenceId) in verifiedLines
        }
        return KwpScanPartition(automatic,deferred.map{it.id},null)
    }

    // Explicit partial mode: only currently confirmed routes may be passed
    // to the existing strict runner. Deferred items remain visible even if a
    // confirmed scan stops early. No UI/native physical binding is enabled here.
    fun runConfirmedSubset(connection:KwpConnectionKey,approved:List<KwpApprovedTarget>,
        verifiedLines:Set<KwpVehicleLineEvidence>,active:()->Boolean,
        open:(KwpApprovedTarget)->KwpReadPort?):KwpPartitionedResult {
        if (!active()) return KwpPartitionedResult(KwpScanResult(KwpScanStop.CANCELLED,emptyList()),emptyList())
        val plan=partition(connection,approved,verifiedLines)
        val reason=plan.blocked ?: if(plan.automatic.isEmpty())KwpScanStop.NO_VERIFIED_VEHICLE_LINE else null
        val scan=if(reason!=null)KwpScanResult(reason,emptyList())
            else run(connection,plan.automatic,verifiedLines,active,open)
        return KwpPartitionedResult(scan,plan.deferred)
    }

    // Existing strict mode preserves all-or-nothing electrical preflight.
    fun run(connection: KwpConnectionKey, approved: List<KwpApprovedTarget>,
        verifiedLines: Set<KwpVehicleLineEvidence>,
        active: () -> Boolean, open: (KwpApprovedTarget) -> KwpReadPort?): KwpScanResult {
        val entries = mutableListOf<KwpScanEntry>()
        fun stop(reason: KwpScanStop) = KwpScanResult(reason,entries.toList())
        if (!active()) return stop(KwpScanStop.CANCELLED)
        val plan=partition(connection,approved,verifiedLines)
        plan.blocked?.let { return stop(it) }
        if(plan.deferred.isNotEmpty())return stop(KwpScanStop.NO_VERIFIED_VEHICLE_LINE)
        val targets=plan.automatic
        for (target in targets) {
            if (!active()) return stop(KwpScanStop.CANCELLED)
            val port = try { open(target) } catch (_: Exception) { null }
                ?: return stop(KwpScanStop.PORT_UNAVAILABLE)
            val report = KwpReadSession.run(port,target.profile,active)
            entries.add(KwpScanEntry(target.id,target.route.id,report))
            if (!active() || report.state == KwpReadState.CANCELLED) return stop(KwpScanStop.CANCELLED)
            // An unconfirmed initialization is NOT a clean ECU rejection.
            // Never change a relay after an ambiguous reply or teardown.
            if (!report.closeConfirmed || report.state !in setOf(KwpReadState.READ_REPLY,KwpReadState.ECU_NEGATIVE))
                return stop(KwpScanStop.SESSION_UNCERTAIN)
        }
        return stop(KwpScanStop.COMPLETED)
    }
}
// No native physical K-Line profile has passed acceptance yet. In particular
// historical MP2 pin 7 and Iveco 30-pin pin 2 are NOT sufficient authorization.
internal object CdpApprovedKwpProfiles {
    val entries: List<KwpApprovedTarget> = emptyList()
}
