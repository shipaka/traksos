package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

internal data class MiniOfflineDtcScope(val kind:String,val make:String,val model:String,val year:Int,
    val variant:String,val generation:String){
    companion object {
        private val term=Regex("[\\p{L}\\p{N}][\\p{L}\\p{N} ._()/+\\-]{0,79}")
        fun from(query:MiniDtcQuery):MiniOfflineDtcScope? {
            val year=query.year.toIntOrNull()?:return null
            val make=query.make.trim();val model=query.model.trim()
            val variant=query.variant.trim();val generation=query.generation.trim()
            if(!query.filterVehicle||query.kind !in setOf("truck","trailer")||!query.yearInputValid()||
                year !in 1900..2100||!listOf(make,model,variant).all(term::matches)||
                generation.isNotEmpty()&&!term.matches(generation))return null
            return MiniOfflineDtcScope(query.kind,make,model,year,variant,generation)
        }
    }

    fun fields():Map<String,String> = buildMap {
        put("kind",kind);put("make",make);put("model",model);put("year",year.toString());put("variant",variant)
        if(generation.isNotEmpty())put("generation",generation)
    }

    fun canonical()="{\"kind\":"+kind.miniJson()+",\"make\":"+make.miniJson()+",\"model\":"+model.miniJson()+
        ",\"year\":"+year+",\"variant\":"+variant.miniJson()+",\"generation\":"+generation.miniJson()+"}"
}
internal data class MiniOfflineDtcLabel(val protocol:String,val make:String,val ecu:String,val code:String,val title:String){
    private val unsafe=Regex("[\\p{C}\\u2028\\u2029]|https?://|www\\.|\\]\\(|<|>",RegexOption.IGNORE_CASE)
    init {
        require(listOf(protocol,make,ecu,code,title).all{it.length in 1..160&&it==it.trim()&&!unsafe.containsMatchIn(it)})
    }
    fun canonical()="{\"protocol\":"+protocol.miniJson()+",\"make\":"+make.miniJson()+",\"ecu\":"+ecu.miniJson()+
        ",\"code\":"+code.miniJson()+",\"title\":"+title.miniJson()+"}"
}
internal data class MiniOfflineDtcPack(val scope:MiniOfflineDtcScope,val records:List<MiniOfflineDtcLabel>,
    val account:String,val expiry:Long,val version:String){
    fun label(code:MiniImportedFaultCode,ecu:String)=records.singleOrNull{
        it.protocol==code.protocol&&it.code==code.code&&it.ecu==ecu
    }?.title

    fun usable(expected:MiniOfflineDtcScope,accountId:String,localExpiry:Long,now:Long)=
        scope==expected&&account==accountId&&expiry>now&&localExpiry>now&&
            records.size in 1..512&&version.matches(Regex("[0-9a-f]{64}"))&&version==payload().miniSha()
    private fun payload()="{\"schema\":1,\"scope\":"+scope.canonical()+",\"records\":"+
        records.joinToString(",",prefix="[",postfix="]"){it.canonical()}+"}"
    fun encoded()=payload().dropLast(1)+",\"accountId\":"+account.miniJson()+",\"expiresAt\":"+expiry+
        ",\"version\":"+version.miniJson()+"}"
}
private fun String.miniSha()=MessageDigest.getInstance("SHA-256").digest(toByteArray(Charsets.UTF_8))
    .joinToString(""){String.format(Locale.ROOT,"%02x",it.toInt() and 255)}
// Inputs have no controls/unpaired surrogates. Match JSON.stringify rather than Android slash escaping.
private fun String.miniJson()="\""+replace("\\","\\\\").replace("\"","\\\"")+"\""

internal const val MINI_OFFLINE_DTC_BYTES=128*1024

internal fun readMiniOfflineDtcPack(o:JSONObject,scope:MiniOfflineDtcScope,account:String,localExpiry:Long,now:Long):MiniOfflineDtcPack {
    fun JSONObject.text(name:String)=get(name) as? String ?: error("text")
    fun JSONObject.integer(name:String):Long {
        val n=get(name) as? Number ?: error("integer")
        return n.toLong().also{require(it.toDouble()==n.toDouble())}
    }
    require(o.integer("schema")==1L)
    val raw=o.getJSONObject("scope")
    require(raw.text("kind")==scope.kind&&raw.text("make")==scope.make&&raw.text("model")==scope.model&&
        raw.integer("year")==scope.year.toLong()&&raw.text("variant")==scope.variant&&raw.text("generation")==scope.generation)
    val rows=o.getJSONArray("records");require(rows.length() in 1..512)
    val labels=List(rows.length()){i->
        val r=rows.getJSONObject(i)
        MiniOfflineDtcLabel(r.text("protocol"),r.text("make"),r.text("ecu"),r.text("code"),r.text("title"))
    }
    return MiniOfflineDtcPack(scope,labels,o.text("accountId"),o.integer("expiresAt"),o.text("version")).also{
        require(it.usable(scope,account,localExpiry,now))
        require(it.encoded().toByteArray(Charsets.UTF_8).size<=MINI_OFFLINE_DTC_BYTES)
    }
}

internal object MiniOfflineDtcStore {
    private const val PREFS="mini_driver_offline_dtc_v1"
    private const val LIMIT=4
    private var epoch=0L
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
    fun key(scope:MiniOfflineDtcScope,origin:String,account:String)=
        (origin.miniJson()+account.miniJson()+scope.canonical()).miniSha()
    @Synchronized fun epoch()=epoch
    @Synchronized fun clear(c:Context){++epoch;prefs(c).edit().clear().apply()}
    @Synchronized fun read(c:Context,key:String,scope:MiniOfflineDtcScope,account:String,expiry:Long,now:Long):MiniOfflineDtcPack?=
        runCatching {
            val raw=prefs(c).getString(key,null)?:return@runCatching null
            require(raw.toByteArray(Charsets.UTF_8).size<=MINI_OFFLINE_DTC_BYTES)
            readMiniOfflineDtcPack(JSONObject(raw),scope,account,expiry,now)
        }.getOrNull()
    @Synchronized fun store(c:Context,key:String,expectedEpoch:Long,pack:MiniOfflineDtcPack?):Boolean{
        if(expectedEpoch!=epoch)return false
        val p=prefs(c);val edit=p.edit().remove(key).remove("time-"+key)
        if(pack!=null){
            p.all.keys.filter{it!=key&&!it.startsWith("time-")}
                .sortedByDescending{p.getLong("time-"+it,0L)}.drop(LIMIT-1)
                .forEach{edit.remove(it).remove("time-"+it)}
            edit.putString(key,pack.encoded()).putLong("time-"+key,System.currentTimeMillis())
        }
        return edit.commit()
    }
}
