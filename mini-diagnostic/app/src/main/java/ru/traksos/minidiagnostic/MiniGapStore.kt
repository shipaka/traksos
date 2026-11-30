package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Separate local queue, not a confirmed ECU profile or raw capture archive.
class MiniGapStore(context:Context){
    private val prefs=context.applicationContext.getSharedPreferences("mini_research_queue_v1",Context.MODE_PRIVATE)
    fun read():List<MiniGapEntry>{
        val raw=prefs.getString("rows","[]").orEmpty()
        if(raw.length>250000)return emptyList()
        return runCatching{
            val a=JSONArray(raw)
            (0 until minOf(a.length(),MiniGapQueue.LIMIT)).mapNotNull{index->
                runCatching{
                    val o=a.getJSONObject(index)
                    val k=MiniGapKey(VehicleKind.valueOf(o.getString("vehicle")),AutocomRecordedRoute.valueOf(o.getString("route")),
                        AutocomRecordedFormat.valueOf(o.getString("format")),MiniCaptureOrigin.valueOf(o.getString("origin")),
                        MiniGapReason.valueOf(o.getString("reason")),o.getString("maker"),o.getString("part"),
                        o.getString("hw"),o.getString("sw"),MiniGapTokenKind.valueOf(o.getString("tokenKind")),o.getString("token"))
                    MiniGapEntry(k,o.getLong("first"),o.getLong("last"),o.getInt("count")).takeIf{MiniGapQueue.valid(it)}
                }.getOrNull()
            }.distinctBy{it.key}
        }.getOrDefault(emptyList())
    }
    private fun write(rows:List<MiniGapEntry>):Boolean{
        val a=JSONArray()
        rows.forEach{r->
            val k=r.key
            a.put(JSONObject().put("vehicle",k.vehicle.name).put("route",k.route.name)
                .put("format",k.format.name).put("origin",k.origin.name).put("reason",k.reason.name)
                .put("maker",k.manufacturer).put("part",k.part).put("hw",k.hardware).put("sw",k.software)
                .put("tokenKind",k.tokenKind.name).put("token",k.token)
                .put("first",r.firstSeen).put("last",r.lastSeen).put("count",r.occurrences))
        }
        val raw=a.toString()
        if(raw.length>250000)return false
        // Explicit disk result; call from IO dispatcher.
        return prefs.edit().putString("rows",raw).commit()
    }
    fun save(key:MiniGapKey):Boolean = synchronized(lock){
        val rows=MiniGapQueue.add(read(),key,System.currentTimeMillis())?:return@synchronized false
        write(rows)
    }
    fun remove(key:MiniGapKey):Boolean = synchronized(lock){write(read().filterNot{it.key==key})}
    companion object{private val lock=Any()}
}
