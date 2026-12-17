package ru.traksos.minidiagnostic

enum class MiniCaptureOrigin(val title:String) {
    UNKNOWN("Адаптер записи неизвестен"),
    TRAKSOS("Запись с TrakSOS (указано вручную)"),
    AUTOCOM("Запись с Autocom (указано вручную)")
}
data class MiniRecordedReport(val id:String,val createdAt:Long,val vehicle:VehicleKind,
    val route:AutocomRecordedRoute,val format:AutocomRecordedFormat,val origin:MiniCaptureOrigin,
    val outcome:AutocomRecordedOutcome,val details:List<String>,val truncated:Boolean)

object MiniReportHistory {
    const val LIMIT=200
    const val PAGE_SIZE=20
    fun lastPage(count:Int):Int = (count.coerceAtLeast(1)-1)/PAGE_SIZE
    const val DETAIL_LIMIT=40
    const val LINE_LIMIT=400
    // An imported result is never a verified connection or a live ECU scan.
    fun create(id:String,now:Long,kind:VehicleKind,route:AutocomRecordedRoute,
        format:AutocomRecordedFormat,origin:MiniCaptureOrigin,input:String,source:String):MiniRecordedReport {
        require(id.matches(Regex("[A-Za-z0-9-]{1,64}")) && now>=0)
        require(route.kind==kind && format in AutocomRecordedRouter.formats(route))
        return fromResult(id,now,kind,route,format,origin,AutocomRecordedRouter.review(kind,route,format,input,source))
    }
    fun fromResult(id:String,now:Long,kind:VehicleKind,route:AutocomRecordedRoute,
        format:AutocomRecordedFormat,origin:MiniCaptureOrigin,r:AutocomRecordedResult):MiniRecordedReport {
        require(id.matches(Regex("[A-Za-z0-9-]{1,64}")) && now>=0)
        require(route.kind==kind && format in AutocomRecordedRouter.formats(route))
        return MiniRecordedReport(id,now,kind,route,format,origin,r.outcome,
            r.details.take(DETAIL_LIMIT).map { it.take(LINE_LIMIT) },
            r.details.size>DETAIL_LIMIT || r.details.any { it.length>LINE_LIMIT })
    }
    fun valid(r:MiniRecordedReport):Boolean =
        r.id.matches(Regex("[A-Za-z0-9-]{1,64}")) && r.createdAt>=0 &&
            r.route.kind==r.vehicle && r.format in AutocomRecordedRouter.formats(r.route) &&
            r.details.size<=DETAIL_LIMIT && r.details.all { it.length<=LINE_LIMIT }
    fun add(existing:List<MiniRecordedReport>,report:MiniRecordedReport):List<MiniRecordedReport> {
        require(valid(report))
        return (listOf(report)+existing.filter { it.id!=report.id && valid(it) }).take(LIMIT)
    }
}
