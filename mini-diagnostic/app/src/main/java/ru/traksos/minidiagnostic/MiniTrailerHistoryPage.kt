package ru.traksos.minidiagnostic

// Preserve modern report ordering and every legacy entry. Never synthesize
// fault details for legacy reports, nor merge entries into a live session.
internal fun <T,U> miniTrailerHistoryPage(modern:List<T>,legacy:List<U>,page:Int):Pair<List<T>,List<U>>{
    val safePage=page.coerceIn(0,miniReferenceLastPage(modern.size+legacy.size))
    val first=safePage*MINI_REFERENCE_PAGE_SIZE
    val current=modern.drop(first).take(MINI_REFERENCE_PAGE_SIZE)
    val old=legacy.drop((first-modern.size).coerceAtLeast(0)).take(MINI_REFERENCE_PAGE_SIZE-current.size)
    return current to old
}
