package ru.traksos.minidiagnostic

// All identities are explicit, scoped keys; no model/year guessing by a text
// prefix, and no interpreting a source-catalogue system ID as the ECU address.
internal data class AutocomVehicleScope(
    val make:String,val model:String,val generation:String,val year:Int,val variant:String,
    val ecuFamily:String,val ecuHardware:String,val ecuSoftware:String
) {
    init {
        require(listOf(make,model,generation,variant,ecuFamily,ecuHardware,ecuSoftware).all(::catalogScopeKey))
        require(year in 1900..2100)
    }
}

internal enum class AutocomOfflineTransport { USB_EXPORT, BLUETOOTH_EXPORT }
internal enum class AutocomEvidenceProtocol { KWP_LIKE, UDS, J1939, J1587, OTHER_REVIEWED }

internal data class AutocomRecordedAdapterScope(
    val adapterModel:String,val adapterFirmware:String,
    val transport:AutocomOfflineTransport,val observedLogicalRoute:String
) {
    init {
        require(listOf(adapterModel,adapterFirmware,observedLogicalRoute).all(::catalogScopeKey))
    }
}
internal data class AutocomExactScope(
    val vehicle:AutocomVehicleScope,val adapter:AutocomRecordedAdapterScope,
    val protocol:AutocomEvidenceProtocol
)

// A reviewed catalogue join is supplied by the app's separate trusted review
// path, never read from the owner catalogue. It can designate an OFFLINE
// capture, not a physical route or a live action. References are opaque IDs,
// not user data, command bytes, pins, URLs, or serial numbers.
internal data class AutocomReviewedOfflineBinding(
    val scope:AutocomExactScope,val source:AutocomCatalogSource,
    val recordId:String,val rowDigest:String,val evidenceRef:String
) {
    init {
        require(recordId.matches(Regex("[0-9]{1,12}")))
        require(CATALOG_DIGEST.matches(rowDigest) && catalogScopeKey(evidenceRef))
    }
}

internal data class AutocomCatalogQuery(
    val systemId:String,val sectionCode:String?=null,val scope:AutocomExactScope?=null
) {
    init {
        require(CATALOG_SYSTEM.matches(systemId))
        require(sectionCode == null || CATALOG_SECTION.matches(sectionCode))
    }
}

internal enum class AutocomSelectionStatus { REVIEWED_OFFLINE, MANUAL_REQUIRED, NOT_SUPPORTED }
internal enum class AutocomSelectionReason {
    MATCHED_REVIEWED_REFERENCE, NO_CATALOGUE_CANDIDATE, SCOPE_REQUIRED,
    NO_REVIEWED_BINDING, UNPINNED_SOURCE, REVIEWED_SCOPE_CONFLICT, STALE_OR_MISMATCHED_EVIDENCE,
    DUPLICATE_LOGICAL_ROW
}
internal data class AutocomSelection(
    val status:AutocomSelectionStatus,val reason:AutocomSelectionReason,
    val candidateCount:Int,val recordId:String?=null,val reviewedEvidenceRef:String?=null
)

internal class AutocomOfflineProfileSelector(
    private val catalog:AutocomOfflineCatalog, reviewed:List<AutocomReviewedOfflineBinding> = emptyList()
) {
    private val byScope=reviewed.toList().groupBy { it.scope }

    fun select(query:AutocomCatalogQuery):AutocomSelection {
        val candidates=catalog.candidates(query.systemId,query.sectionCode)
        val count=candidates.size
        fun manual(reason:AutocomSelectionReason) =
            AutocomSelection(AutocomSelectionStatus.MANUAL_REQUIRED,reason,count)

        if(count==0) return AutocomSelection(
            AutocomSelectionStatus.NOT_SUPPORTED,AutocomSelectionReason.NO_CATALOGUE_CANDIDATE,0
        )
        if(!catalog.hasIndependentSourcePin) return manual(AutocomSelectionReason.UNPINNED_SOURCE)
        val scope=query.scope ?: return manual(AutocomSelectionReason.SCOPE_REQUIRED)
        if(query.sectionCode == null) return manual(AutocomSelectionReason.SCOPE_REQUIRED)
        val bindings=byScope[scope].orEmpty()
        if(bindings.isEmpty()) return manual(AutocomSelectionReason.NO_REVIEWED_BINDING)
        // Do not collapse duplicate entries, even if they look equivalent in this edition.
        if(bindings.size!=1) return manual(AutocomSelectionReason.REVIEWED_SCOPE_CONFLICT)
        val binding=bindings.single()
        if(binding.source!=catalog.source) return manual(AutocomSelectionReason.STALE_OR_MISMATCHED_EVIDENCE)
        val row=catalog.record(binding.recordId)
        if(row==null || row.rowDigest!=binding.rowDigest ||
            row.sectionCode!=query.sectionCode || row.systemId!=query.systemId
        ) return manual(AutocomSelectionReason.STALE_OR_MISMATCHED_EVIDENCE)
        if(candidates.count { it.simulationIndex==row.simulationIndex &&
            it.protocolName==row.protocolName && it.templateDigest==row.templateDigest
        } != 1) return manual(AutocomSelectionReason.DUPLICATE_LOGICAL_ROW)
        return AutocomSelection(
            AutocomSelectionStatus.REVIEWED_OFFLINE,AutocomSelectionReason.MATCHED_REVIEWED_REFERENCE,
            count,row.sourceRecordId,binding.evidenceRef
        )
    }
}
