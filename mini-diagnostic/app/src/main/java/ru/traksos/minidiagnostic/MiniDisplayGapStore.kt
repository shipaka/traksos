package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Local-only. No MiniResearchSync/outbox, no raw capture or vehicle identifiers.
internal class MiniDisplayGapStore(context:Context){
    private val prefs=context.applicationContext.getSharedPreferences("mini_display_gap_v1",Context.MODE_PRIVATE)
    fun read():List<MiniDisplayGapEntry>?=synchronized(lock){readLocked()}
    private fun readLocked():List<MiniDisplayGapEntry>?{
        return runCatching{
            val raw=prefs.getString("rows","[]")?:error("Missing journal")
            require(raw.length<=100000)
            val a=JSONArray(raw)
            require(a.length()<=MiniDisplayGapQueue.LIMIT)
            val rows=(0 until a.length()).map{i->
                val o=a.getJSONObject(i)
                MiniDisplayGapEntry(MiniDisplayGapKey(DisplayReferenceEdition.valueOf(o.getString("edition")),
                    if(o.isNull("target"))null else o.getString("target"),o.getString("code"),
                    DisplayBatchStatus.valueOf(o.getString("status"))),
                    o.getLong("first"),o.getLong("last"),o.getInt("count"))
            }
            require(rows.all{MiniDisplayGapQueue.valid(it)}&&rows.distinctBy{it.key}.size==rows.size)
            rows
        }.getOrNull()
    }
    private fun write(rows:List<MiniDisplayGapEntry>):Boolean{
        val a=JSONArray()
        rows.forEach{r->
            a.put(JSONObject().put("edition",r.key.edition.name)
                .put("target",r.key.targetId?:JSONObject.NULL).put("code",r.key.code)
                .put("status",r.key.status.name).put("first",r.first).put("last",r.last).put("count",r.observations))
        }
        return prefs.edit().putString("rows",a.toString()).commit()
    }
    fun save(keys:List<MiniDisplayGapKey>):Boolean=synchronized(lock){
        val old=readLocked()?:return@synchronized false
        val rows=MiniDisplayGapQueue.add(old,keys,System.currentTimeMillis())?:return@synchronized false
        write(rows)
    }
    fun remove(key:MiniDisplayGapKey):Boolean=synchronized(lock){
        val rows=readLocked()?:return@synchronized false
        write(rows.filterNot{it.key==key})
    }
    companion object{private val lock=Any()}
}
