package ru.traksos.minidiagnostic

// Filters apply to recorded observations only, never to inferred ECU health.
internal enum class MiniObservedFaultStatus(val title:String){
    ALL("Все"), ACTIVE("Активные"), STORED("Сохранённые");

    fun matches(lastActive:Boolean):Boolean = when(this){
        ALL -> true
        ACTIVE -> lastActive
        STORED -> !lastActive
    }
}

internal fun miniFilterObservedFaults(faults:List<MiniFaultSummary>,system:TruckSystem?,
    status:MiniObservedFaultStatus,query:String,searchLabel:(MiniFaultSummary)->String):List<MiniFaultSummary> {
    val parsed=MiniEcuQuery(query)
    return faults.filter{fault->
        (system==null || fault.key.system==system) && status.matches(fault.lastActive) &&
            parsed.matches(fault.key) && (parsed.text.isBlank() || miniSelectionMatches(searchLabel(fault),parsed.text))
    }
}

// Page and filter are presentation-only. Never lose an observation due to a
// previously selected filter or a shrinking list after a refresh.
internal fun miniObservedFaultPage(page:Int,count:Int,size:Int=20):Int =
    page.coerceIn(0,miniReferenceLastPage(count,size))
