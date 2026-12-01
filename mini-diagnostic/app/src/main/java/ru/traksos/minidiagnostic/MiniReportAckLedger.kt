package ru.traksos.minidiagnostic

// Bounded local evidence of an exact server ACK, not an authorization grant.
// Account binding is stored separately alongside the IDs in the same commit
// as report outbox removal. No comment, location, key or report payload here.
internal object MiniReportAckLedger {
    const val MAX_RECEIPTS=4096
    fun valid(account:String,ids:List<String>):Boolean =
        MiniAnnotationTransportPolicy.uuid(account)&&ids.size<=MAX_RECEIPTS&&
            ids.toSet().size==ids.size&&ids.all{MiniAnnotationTransportPolicy.uuid(it)}
    fun record(account:String,old:List<String>,reportId:String,accepted:Any?):List<String>?{
        if(!valid(account,old)||!MiniAnnotationTransportPolicy.uuid(reportId)||
            accepted !is String||accepted!=reportId)return null
        // Newest exact receipt at end. Expiry/eviction never establishes an
        // ACK: an older missing ID requires future server reconciliation.
        return (old.filterNot{it==reportId}+reportId).takeLast(MAX_RECEIPTS)
    }
}
