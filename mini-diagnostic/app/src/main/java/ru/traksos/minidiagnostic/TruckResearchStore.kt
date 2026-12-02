package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Separate local research queue; no VIN, raw traffic, automatic upload or authenticated evidence.
class TruckResearchStore(context:Context) {
    private val prefs=context.getSharedPreferences("truck_research_gaps_v1",Context.MODE_PRIVATE)
    fun read():List<TruckResearchEntry> {
        val raw=prefs.getString("rows","[]").orEmpty()
        if(raw.length>150000) return emptyList()
        return runCatching {
            val a=JSONArray(raw)
            (0 until minOf(a.length(),TruckResearchQueue.LIMIT)).mapNotNull { i ->
                runCatching {
                    val o=a.getJSONObject(i)
                    val config=TruckConfiguration(o.getString("maker"),o.getString("family"),
                        if(o.isNull("year"))null else o.getInt("year"),o.getString("generation"),TruckSystem.valueOf(o.getString("system")))
                    val key=TruckEcuProfileKey(config,o.getString("part"),o.getString("hw"),o.getString("sw"),
                        o.getString("adapter"),o.getString("firmware"),o.getString("cable"),TruckProtocolFamily.valueOf(o.getString("protocol")))
                    val reason=TruckResearchReason.valueOf(o.getString("reason"))
                    val now=o.getLong("time")
                    val count=o.getInt("count")
                    require(count>0)
                    TruckResearchQueue.add(emptyList(),key,reason,now).single().copy(occurrences=count)
                }.getOrNull()
            }
        }.getOrDefault(emptyList())
    }
    fun save(key:TruckEcuProfileKey,reason:TruckResearchReason):Boolean {
        val rows=TruckResearchQueue.add(read(),key,reason,System.currentTimeMillis())
        val a=JSONArray()
        rows.forEach { row ->
            val k=row.key;val c=k.configuration
            a.put(JSONObject().put("maker",c.maker).put("family",c.family).put("year",c.year?:JSONObject.NULL)
                .put("generation",c.generation).put("system",c.system.name).put("part",k.ecuPart)
                .put("hw",k.ecuHardware).put("sw",k.ecuSoftware).put("adapter",k.adapterModel)
                .put("firmware",k.adapterFirmware).put("cable",k.cableId).put("protocol",k.protocol.name)
                .put("reason",row.reason.name).put("time",row.lastSeenMs).put("count",row.occurrences))
        }
        // apply updates in-memory synchronously, writes to disk asynchronously.
        val encoded=a.toString()
        if(encoded.length>150000)return false
        prefs.edit().putString("rows",encoded).apply()
        return true
    }
    fun clear(){prefs.edit().remove("rows").apply()}
}
