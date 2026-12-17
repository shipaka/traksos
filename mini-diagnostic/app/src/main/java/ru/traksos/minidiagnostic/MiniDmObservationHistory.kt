package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// Exact accepted manual DM snapshots, including explicit empty results.
internal data class MiniDmSnapshot(val vehicleKey:String,val system:TruckSystem,val scanId:String,val atMs:Long,val dm:TruckDm){
    fun comparable()=vehicleKey.isNotBlank()&&system!=TruckSystem.UNKNOWN&&scanId.isNotBlank()&&atMs>=0&&
        (dm.explicitNoCodes&&dm.codes.isEmpty()||!dm.explicitNoCodes&&dm.codes.isNotEmpty()&&dm.codes.all{it.spn!=null&&!it.legacyConversion})
}
internal data class MiniDmCodeKey(val spn:Int,val fmi:Int)
internal data class MiniDmComparison(val before:MiniDmSnapshot,val after:MiniDmSnapshot,
    val added:List<MiniDmCodeKey>,val remained:List<MiniDmCodeKey>,val notSeenAfter:List<MiniDmCodeKey>)
internal object MiniDmObservationHistory {
    fun canCompare(before:MiniDmSnapshot,after:MiniDmSnapshot)=before.comparable()&&after.comparable()&&
        before.vehicleKey==after.vehicleKey&&before.system==after.system&&before.dm.sourceAddress==after.dm.sourceAddress&&
        before.dm.kind==after.dm.kind&&before.scanId!=after.scanId&&before.atMs<after.atMs
    fun compare(before:MiniDmSnapshot,after:MiniDmSnapshot):MiniDmComparison?{
        if(!canCompare(before,after))return null
        fun keys(s:MiniDmSnapshot)=s.dm.codes.mapNotNull{c->c.spn?.let{MiniDmCodeKey(it,c.fmi)}}.toSet()
        val a=keys(before);val b=keys(after)
        val order=compareBy<MiniDmCodeKey>{it.spn}.thenBy{it.fmi}
        return MiniDmComparison(before,after,(b-a).sortedWith(order),(a intersect b).sortedWith(order),(a-b).sortedWith(order))
    }
    fun snapshot(row:JSONObject,vehicleKey:String):MiniDmSnapshot?{
        if(vehicleKey.isBlank()||row.optString("vehicleKey")!=vehicleKey)return null
        // Legacy local rows may predate the origin field; they remain manual, never live evidence.
        if(row.optString("origin") !in listOf("","MANUAL_IMPORT_UNVERIFIED"))return null
        val system=TruckSystem.entries.firstOrNull{it.name==row.optString("system")&&it!=TruckSystem.UNKNOWN}?:return null
        val pgn=when(row.optString("protocol")){"DM1"->65226;"DM2"->65227;else->return null}
        val outcome=row.optString("outcome")
        if(outcome !in listOf("RECORDS","EMPTY_OBSERVATION"))return null
        val sa=row.optString("source").removePrefix("SA ").toIntOrNull()?:return null
        val hex=row.optString("rawHex")
        if(hex.length !in 12..3570||hex.length%2!=0||!hex.matches(Regex("[0-9A-Fa-f]+")))return null
        val dm=TruckJ1939.decode(pgn,sa,hex.chunked(2).map{it.toInt(16).toByte()}.toByteArray())?:return null
        if(dm.explicitNoCodes!=(outcome=="EMPTY_OBSERVATION"))return null
        val id=row.optString("scanId");val time=row.optLong("time",-1)
        if(id.isBlank()||time<0)return null
        return MiniDmSnapshot(vehicleKey,system,id,time,dm)
    }
}

// Existing preference key/row format retained; never overwrite a damaged
// history or silently discard observations at the cap.
internal class MiniTruckObservationStore(context:Context){
    private val prefs=context.applicationContext.getSharedPreferences("truck_offline_observations_v1",0)
    private fun readStrict():List<JSONObject>{
        val raw=prefs.getString("entries","[]").orEmpty()
        require(raw.length<=MAX_CHARS){"HISTORY_SIZE"}
        val a=JSONArray(raw)
        require(a.length()<=LIMIT){"HISTORY_LIMIT"}
        return (0 until a.length()).map{a.getJSONObject(it)}
    }
    fun read():Result<List<JSONObject>> = synchronized(lock){runCatching{readStrict()}}
    fun append(row:JSONObject):Result<List<JSONObject>> = synchronized(lock){runCatching{
        val previous=readStrict()
        require(previous.size<LIMIT){"HISTORY_LIMIT"}
        val rows=listOf(row)+previous
        val a=JSONArray();rows.forEach{a.put(it)}
        val raw=a.toString()
        require(raw.length<=MAX_CHARS){"HISTORY_SIZE"}
        check(prefs.edit().putString("entries",raw).commit()){"WRITE_FAILED"}
        rows
    }}
    fun clear():Boolean=synchronized(lock){prefs.edit().remove("entries").commit()}
    companion object{
        const val LIMIT=200
        const val PAGE_SIZE=20
        private const val MAX_CHARS=4_000_000
        private val lock=Any()
    }
}
