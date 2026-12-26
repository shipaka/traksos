package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal data class MiniOfflineDtcScope(val kind:String,val make:String,val model:String,val year:Int,
    val variant:String,val generation:String){
    companion object {
        private val term=Regex("[\\p{L}\\p{N}][\\p{L}\\p{N} ._()/+\\-]{0,79}")
        fun from(kind:String,make:String,model:String,year:String,variant:String,generation:String):MiniOfflineDtcScope? {
            val y=year.toIntOrNull()?:return null
            if(kind !in setOf("truck","trailer")||!year.matches(Regex("[0-9]{4}"))||
                y !in 1900..2100||!listOf(make,model,variant,generation).all(term::matches))return null
            return MiniOfflineDtcScope(kind,make,model,y,variant,generation)
        }
    }

    fun fields():Map<String,String> = buildMap {
        put("kind",kind);put("make",make);put("model",model);put("year",year.toString());put("variant",variant)
        put("generation",generation)
    }

    fun canonical()="{\"kind\":"+kind.miniJson()+",\"make\":"+make.miniJson()+",\"model\":"+model.miniJson()+
        ",\"year\":"+year+",\"variant\":"+variant.miniJson()+",\"generation\":"+generation.miniJson()+"}"
}
internal data class MiniOfflineDtcCode(val protocol:String,val code:String){
    fun valid()=when(protocol){
        "UDS"->code.matches(Regex("[0-9A-F]{6}"))
        "J1939"->code.split(':').let{it.size==2&&it[0].matches(Regex("0|[1-9][0-9]{0,5}"))&&
            it[1].matches(Regex("0|[1-9][0-9]?"))&&it[0].toInt() in 0..524286&&it[1].toInt() in 0..31}
        else->false
    }
}
internal data class MiniOfflineDtcIdentity(val code:MiniOfflineDtcCode,val make:String,val ecu:String){
    fun valid()=code.valid()&&listOf(make,ecu).all{it.length in 1..160&&it==it.trim()&&!it.any(Char::isISOControl)}
}
internal data class MiniOfflineDtcLabel(val protocol:String,val make:String,val ecu:String,val code:String,val title:String){
    private val unsafe=Regex("[\\p{C}\\u2028\\u2029]|https?://|www\\.|\\]\\(|<|>",RegexOption.IGNORE_CASE)
    init {
        require(MiniOfflineDtcCode(protocol,code).valid())
        require(listOf(protocol,make,ecu,code,title).all{it.length in 1..160&&it==it.trim()&&!unsafe.containsMatchIn(it)})
    }
    fun canonical()="{\"protocol\":"+protocol.miniJson()+",\"make\":"+make.miniJson()+",\"ecu\":"+ecu.miniJson()+
        ",\"code\":"+code.miniJson()+",\"title\":"+title.miniJson()+"}"
}
internal data class MiniOfflineDtcPack(val scope:MiniOfflineDtcScope,val records:List<MiniOfflineDtcLabel>,
    val account:String,val expiry:Long,val version:String){
    fun label(identity:MiniOfflineDtcIdentity):String?=if(!identity.valid())null else records.singleOrNull{
        it.protocol==identity.code.protocol&&it.code==identity.code.code&&it.make==identity.make&&it.ecu==identity.ecu
    }?.title

    fun usable(expected:MiniOfflineDtcScope,accountId:String,localExpiry:Long,now:Long)=
        scope==expected&&account==accountId&&expiry>now&&localExpiry>now&&
            expiry<=localExpiry&&expiry-now<=24*60*60*1000L&&records.size in 1..512&&records.map{listOf(it.protocol,it.make,it.ecu,it.code)}.distinct().size==records.size&&version.matches(Regex("[0-9a-f]{64}"))&&version==payload().miniSha()
    private fun payload()="{\"schema\":1,\"scope\":"+scope.canonical()+",\"records\":"+
        records.joinToString(",",prefix="[",postfix="]"){it.canonical()}+",\"accountId\":"+account.miniJson()+",\"expiresAt\":"+expiry+"}"
    fun encoded()=payload().dropLast(1)+",\"version\":"+version.miniJson()+"}"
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
    require(o.keys().asSequence().toSet()==setOf("schema","scope","records","accountId","expiresAt","version"))
    require(o.integer("schema")==1L)
    val raw=o.getJSONObject("scope")
    require(raw.keys().asSequence().toSet()==setOf("kind","make","model","year","variant","generation"))
    require(raw.text("kind")==scope.kind&&raw.text("make")==scope.make&&raw.text("model")==scope.model&&
        raw.integer("year")==scope.year.toLong()&&raw.text("variant")==scope.variant&&raw.text("generation")==scope.generation)
    val rows=o.getJSONArray("records");require(rows.length() in 1..512)
    val labels=List(rows.length()){i->
        val r=rows.getJSONObject(i)
        require(r.keys().asSequence().toSet()==setOf("protocol","make","ecu","code","title"))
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
    private val changes=MutableStateFlow(0L)
    val changeEpoch=changes.asStateFlow()
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
    fun key(scope:MiniOfflineDtcScope,origin:String,account:String)=
        (origin.miniJson()+account.miniJson()+scope.canonical()).miniSha()
    @Synchronized fun epoch()=epoch
    @Synchronized fun clear(c:Context){++epoch;prefs(c).edit().clear().commit();changes.value=epoch}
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
