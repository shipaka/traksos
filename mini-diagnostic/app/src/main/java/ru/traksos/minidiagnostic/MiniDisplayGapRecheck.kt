package ru.traksos.minidiagnostic

// Read-only reevaluation using the installed compiled reference lookup.
// A reference match is not a repaired vehicle, verified ECU, or electronic DTC.
internal enum class DisplayGapCurrentState {
    EXACT_REFERENCE, PARTIAL_FIELDS, NOT_FOUND, OUTSIDE_SCOPE
}
internal data class DisplayGapRecheckRow(val original:MiniDisplayGapEntry,
    val current:DisplayGapCurrentState,val lookup:DisplayLookup?,
    val sourceClass:DisplayBatchSourceClass)
internal data class DisplayGapRecheckReport(val rows:List<DisplayGapRecheckRow>){
    val exact get()=rows.count{it.current==DisplayGapCurrentState.EXACT_REFERENCE}
    val partial get()=rows.count{it.current==DisplayGapCurrentState.PARTIAL_FIELDS}
    val unknown get()=rows.count{it.current==DisplayGapCurrentState.NOT_FOUND}
    val outside get()=rows.count{it.current==DisplayGapCurrentState.OUTSIDE_SCOPE}
    // Preserve historical keys/counts; omit currently exact matches from a
    // newly requested pending-only snapshot. Never silently delete history.
    fun pendingSnapshot()=rows.filter{it.current==DisplayGapCurrentState.PARTIAL_FIELDS||
        it.current==DisplayGapCurrentState.NOT_FOUND}.map{it.original}
}
internal object MiniDisplayGapRecheck {
    fun review(rows:List<MiniDisplayGapEntry>):DisplayGapRecheckReport{
        require(rows.size<=MiniDisplayGapQueue.LIMIT)
        return DisplayGapRecheckReport(rows.map{row->
            val k=row.key
            val source=DisplayReferenceBatch.sourceClass(k.edition)
            if(!MiniDisplayGapQueue.valid(row))
                DisplayGapRecheckRow(row,DisplayGapCurrentState.OUTSIDE_SCOPE,null,source)
            else {
                val match=DisplayReferenceLookup.find(k.edition,k.code)
                val state=when{
                    match==null->DisplayGapCurrentState.NOT_FOUND
                    match.exactPair->DisplayGapCurrentState.EXACT_REFERENCE
                    else->DisplayGapCurrentState.PARTIAL_FIELDS
                }
                DisplayGapRecheckRow(row,state,match,source)
            }
        })
    }
}
