package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Separate local queue, not a confirmed ECU profile or raw capture archive.
class MiniGapStore(context:Context){
    private val app=context.applicationContext
    private val prefs=context.applicationContext.getSharedPreferences("mini_research_queue_v1",Context.MODE_PRIVATE)
    internal fun read():MiniGapReadState = synchronized(lock){MiniGapReadState.capture(::readStrict)}
    internal fun readStrict():List<MiniGapEntry>{
        val raw=prefs.getString("rows","[]").orEmpty()
        require(raw.length<=MAX_LOCAL_CHARS)
        return run {
            val a=JSONArray(raw)
            require(a.length()<=MiniGapQueue.LIMIT)
            (0 until a.length()).map{index->
                    val o=a.getJSONObject(index)
                    val k=MiniGapKey(VehicleKind.valueOf(o.getString("vehicle")),AutocomRecordedRoute.valueOf(o.getString("route")),
                        AutocomRecordedFormat.valueOf(o.getString("format")),MiniCaptureOrigin.valueOf(o.getString("origin")),
                        MiniGapReason.valueOf(o.getString("reason")),o.getString("maker"),o.getString("part"),
                        o.getString("hw"),o.getString("sw"),MiniGapTokenKind.valueOf(o.getString("tokenKind")),o.getString("token"))
                    MiniGapEntry(k,o.getLong("first"),o.getLong("last"),o.getInt("count")).also{require(MiniGapQueue.valid(it))}
            }.also{require(it.map{r->r.key}.distinct().size==it.size)}
        }
    }
    private fun write(rows:List<MiniGapEntry>,outbox:JSONArray?=null):Boolean{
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
        if(raw.length>MAX_LOCAL_CHARS)return false
        // Explicit disk result; call from IO dispatcher.
        val edit=prefs.edit().putString("rows",raw)
        if(outbox!=null)edit.putString("outbox",outbox.toString())
        return edit.commit()
    }
    fun save(key:MiniGapKey):Boolean = saveBatch(listOf(key))
    fun saveBatch(keys:List<MiniGapKey>):Boolean {
        val ok=synchronized(lock){
            val old=runCatching{readStrict()}.getOrNull()?:return@synchronized false
            val rows=MiniGapQueue.addBatch(old,keys,System.currentTimeMillis())?:return@synchronized false
            if(!prefs.getBoolean("researchEnrolled",false))return@synchronized write(rows)
            val out=runCatching{MiniResearchSync.outbox(app)}.getOrNull()?:return@synchronized false
            val distinct=keys.distinct()
            if(out.length()+distinct.size>1000)return@synchronized false
            val byKey=rows.associateBy{it.key}
            for(key in distinct)out.put(MiniResearchSync.event(byKey.getValue(key),1))
            // Both the local journal and outbox are committed in the same preference edit.
            write(rows,out)
        }
        if(ok)MiniResearchSync.schedule(app)
        return ok
    }
    fun remove(key:MiniGapKey):Boolean = synchronized(lock){
        val old=runCatching{readStrict()}.getOrNull()?:return@synchronized false
        write(old.filterNot{it.key==key})
    }
    companion object{internal val lock=Any();private const val MAX_LOCAL_CHARS=2_000_000}
}
