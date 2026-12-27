package ru.traksos.minidiagnostic

import java.io.File

// These filters describe file provenance only; they never validate an ECU session.
internal enum class MiniParameterHistoryFilter(val title:String){
    ALL("Все"), RECOVERED("Прерванные");

    fun matches(file:File):Boolean = file.name.startsWith("params-VERIFIED_ECU-") &&
        (this==ALL || file.name.endsWith(".partial.csv"))
}

internal fun miniParameterHistoryPage(files:List<File>,filter:MiniParameterHistoryFilter,page:Int):Pair<Int,List<File>> {
    val filtered=files.filter(filter::matches)
    val safePage=page.coerceIn(0,miniHistoryLastPage(filtered.size))
    return safePage to filtered.drop(safePage*MINI_HISTORY_PAGE_SIZE).take(MINI_HISTORY_PAGE_SIZE)
}
