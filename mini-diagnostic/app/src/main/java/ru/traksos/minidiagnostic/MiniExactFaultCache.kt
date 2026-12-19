package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

// This scope is declared by the user; the import cannot attest the physical truck or ECU.
internal data class MiniExactFaultScope(
    val vehicle:MiniDtcQuery,
    val protocol:String,
    val ecu:String,
) {
    fun valid()=vehicle.valid()&&vehicle.filterVehicle&&!vehicle.bySpn&&vehicle.year.isNotBlank()&&
        vehicle.value==vehicle.value.trim()&&protocol in setOf("J1939","UDS")&&
        ecu.length in 1..120&&ecu==ecu.trim()&&ecu.none{it.isISOControl()}

    fun select(results:MiniDtcResults):MiniDtcLink? {
        if(!valid()||results.hasMore||results.total!=results.items.size)return null
        return results.items.filter{
            it.protocol==protocol&&it.ecu==ecu&&it.code==vehicle.value
        }.singleOrNull()?.links?.singleOrNull()
    }

    // Only the scope fingerprint and fetched card are persisted, never the key or capture.
    fun cacheKey(server:String,account:String,expires:Long):String {
        val fields=vehicle.fields().toSortedMap().entries.flatMap{listOf(it.key,it.value)}
        val input=(listOf(server,account,expires.toString(),protocol,ecu)+fields)
            .joinToString(""){it.length.toString()+":"+it}
        return MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
            .joinToString(""){String.format(Locale.ROOT,"%02x",it.toInt() and 255)}
    }
}

internal data class MiniImportedFaultCode(val protocol:String,val code:String) {
    companion object {
        private val pair=Regex("SPN ([0-9]{1,6}) / FMI ([0-9]{1,2})")
        private val uds=Regex("[0-9A-F]{6}")
        fun fromDisplay(protocol:TruckOfflineProtocol?,label:String):MiniImportedFaultCode?=when(protocol){
            TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2 ->
                pair.matchEntire(label)?.destructured?.let{(a,b)->
                    val spn=a.toInt();val fmi=b.toInt()
                    if(spn in 0..524287&&fmi in 0..31)MiniImportedFaultCode("J1939","$spn:$fmi") else null
                }
            TruckOfflineProtocol.UDS -> label.takeIf{uds.matches(it)}?.let{MiniImportedFaultCode("UDS",it)}
            else -> null
        }
    }
}

internal object MiniExactFaultCache {
    private const val PREFS="mini_exact_techbase_cache_v1"
    private const val TTL=24*60*60*1000L
    private const val LIMIT=8
    private var generation=0L
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE)

    @Synchronized fun generation()=generation

    @Synchronized fun clear(c:Context){
        ++generation
        prefs(c).edit().clear().apply()
    }

    @Synchronized fun read(c:Context,key:String,now:Long):MiniSharedTechBaseMaterial? = runCatching {
        val encoded=prefs(c).getString(key,null) ?: return@runCatching null
        require(encoded.length<=96_000)
        val entry=JSONObject(encoded)
        val savedAt=entry.getLong("savedAt")
        require(now>=savedAt&&now-savedAt<TTL)
        val svg=entry.getJSONArray("svg")
        val params=entry.getJSONArray("parameters")
        require(svg.length()<=4&&params.length()<=24)
        fun strings(name:String,max:Int):List<String>{
            val values=entry.getJSONArray(name)
            require(values.length()<=max)
            return List(values.length()){values.getString(it)}
        }
        MiniSharedTechBaseMaterial(entry.getString("id"),entry.getString("version"),
            entry.getString("title"),entry.getString("warning"),entry.getString("caption"),
            strings("labels",3),strings("notes",4),strings("svg",4),
            List(params.length()){i->
                val p=params.getJSONObject(i)
                MiniSharedMaterialParameter(p.getString("label"),p.getString("value"),p.getString("unit"),p.getString("condition"))
            })
    }.getOrNull()

    @Synchronized fun replace(c:Context,key:String,observedGeneration:Long,now:Long,card:MiniSharedTechBaseMaterial?){
        if(observedGeneration!=generation)return
        val p=prefs(c)
        val e=p.edit().remove(key)
        if(card!=null){
            p.all.entries.asSequence().filter{it.key!=key}
                .map{it.key to (runCatching{JSONObject(it.value as String).getLong("savedAt")}.getOrDefault(0))}
                .sortedByDescending{it.second}.drop(LIMIT-1).forEach{e.remove(it.first)}
            val encoded=JSONObject().put("savedAt",now).put("id",card.id).put("version",card.version)
                .put("title",card.title).put("warning",card.warning).put("caption",card.caption)
                .put("labels",JSONArray(card.labels)).put("notes",JSONArray(card.notes)).put("svg",JSONArray(card.svg))
                .put("parameters",JSONArray(card.parameters.map{
                    JSONObject().put("label",it.label).put("value",it.value).put("unit",it.unit).put("condition",it.condition)
                })).toString()
            if(encoded.length<=96_000)e.putString(key,encoded)
        }
        e.apply()
    }
}
