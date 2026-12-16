package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Only summaries of manual imports, not raw capture files or physical-device identifiers.
class MiniReportStore(context:Context) {
    private val prefs=context.applicationContext.getSharedPreferences("mini_common_import_history_v1",Context.MODE_PRIVATE)
    // Failure is not an empty history. Keep old bytes intact and expose an explicit recovery state.
    fun read():Result<List<MiniRecordedReport>> = synchronized(lock){runCatching{readStrict()}}
    private fun readStrict():List<MiniRecordedReport> {
        val raw=prefs.getString("rows","[]").orEmpty()
        require(raw.length<=MAX_CHARS)
        return run {
            val a=JSONArray(raw)
            require(a.length()<=MiniReportHistory.LIMIT)
            (0 until a.length()).map { i ->
                    val o=a.getJSONObject(i)
                    val d=o.getJSONArray("details")
                    require(d.length()<=MiniReportHistory.DETAIL_LIMIT)
                    MiniRecordedReport(o.getString("id"),o.getLong("time"),VehicleKind.valueOf(o.getString("vehicle")),
                        AutocomRecordedRoute.valueOf(o.getString("route")),AutocomRecordedFormat.valueOf(o.getString("format")),
                        MiniCaptureOrigin.valueOf(o.getString("origin")),AutocomRecordedOutcome.valueOf(o.getString("outcome")),
                        (0 until d.length()).map { d.getString(it) },o.getBoolean("truncated"))
                        .also{require(MiniReportHistory.valid(it))}
            }.also{require(it.map{r->r.id}.distinct().size==it.size)}
        }
    }
    fun save(report:MiniRecordedReport):Boolean = synchronized(lock){
        val old=runCatching{readStrict()}.getOrNull()?:return@synchronized false
        if(old.none{it.id==report.id}&&old.size>=MiniReportHistory.LIMIT)return@synchronized false
        val rows=MiniReportHistory.add(old,report)
        val a=JSONArray()
        rows.forEach { r ->
            val d=JSONArray();r.details.forEach { d.put(it) }
            a.put(JSONObject().put("id",r.id).put("time",r.createdAt).put("vehicle",r.vehicle.name)
                .put("route",r.route.name).put("format",r.format.name).put("origin",r.origin.name)
                .put("outcome",r.outcome.name).put("details",d).put("truncated",r.truncated))
        }
        val raw=a.toString()
        if(raw.length>MAX_CHARS)return@synchronized false
        prefs.edit().putString("rows",raw).commit()
    }
    fun clear():Boolean=synchronized(lock){prefs.edit().remove("rows").commit()}
    companion object{
        private val lock=Any()
        private const val MAX_CHARS=4_000_000
    }
}
