package ru.traksos.minidiagnostic

import android.content.Context
import androidx.work.*
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit

data class MiniAssignedOrder(val id:String,val number:String,val brand:String,val model:String,val status:String)
data class MiniGarageVehicle(val id:String,val brand:String,val model:String,val plate:String,val year:Int?=null)
data class MiniReportPoint(val lat:Double,val lon:Double,val capturedAt:Long,val accuracyM:Double)
object MiniPrivateHistory {
    private val lock=Any()
    private val transferLock=Any()
    private val garageMemory=MiniGarageMemory()
    private const val CURSOR="retryAfterId"
    internal fun rejected(c:Context)=prefs(c).getStringSet("rejectedReports",emptySet()).orEmpty().size
    internal fun lastSuccess(c:Context)=prefs(c).getLong("lastPrivateDelivery",0L)
    private const val WORK="mini-private-history-upload"
    private const val PERIODIC="mini-private-history-periodic"
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)
    internal fun acceptsLive(c:Context)=prefs(c).getBoolean("liveReports",false)
    fun expiry(c:Context)=prefs(c).getLong("expiry",0)
    fun linked(c:Context)=prefs(c).getString("account","").orEmpty().isNotEmpty()
    fun pending(c:Context)=synchronized(lock){outbox(c).length()}
    private fun outbox(c:Context)=JSONArray(prefs(c).getString("outbox","[]")?:"[]")
    internal class MiniHttpFailure(val status:Int):IllegalStateException("Mini subscription request failed")
    private fun request(path:String,key:String,body:JSONObject?=null,maxResponse:Int=4096):JSONObject {
        check(BuildConfig.MINI_API_URL.isNotBlank())
        val conn=URL(BuildConfig.MINI_API_URL+path).openConnection() as HttpURLConnection
        try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=10000
            conn.setRequestProperty("X-Mini-Subscription-Key",key)
            if(body!=null){
                conn.requestMethod="POST";conn.doOutput=true;conn.setRequestProperty("Content-Type","application/json")
                val bytes=body.toString().toByteArray(Charsets.UTF_8)
                conn.setFixedLengthStreamingMode(bytes.size)
                conn.outputStream.use{it.write(bytes)}
            }
            val status=conn.responseCode
            if(status!=200)throw MiniHttpFailure(status)
            return conn.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream();val b=ByteArray(512)
                while(true){val n=stream.read(b);if(n<0)break;if(n==0||out.size()+n>maxResponse)throw IllegalArgumentException("response");out.write(b,0,n)}
                JSONObject(out.toString("UTF-8"))
            }
        }finally{conn.disconnect()}
    }
    internal fun account(c:Context)=prefs(c).getString("account","").orEmpty()
    internal fun journal(c:Context,owner:String,data:JSONObject?=null):JSONObject {
        val key=synchronized(lock){
            check(owner.isNotBlank() && owner==account(c))
            prefs(c).getString("key","").orEmpty()
        }
        check(key.isNotBlank())
        val result=request("/api/mini/subscription/journal",key,data,1_000_000)
        synchronized(lock){check(account(c)==owner && prefs(c).getString("key","")==key)}
        return result
    }
    // Garage cards are fetched into memory for the currently linked account.
    // An in-memory grant bound to the current linked account. No offline unlock
    // from a subscription, a debug flag or a previously selected UI branch.
    internal class ManualWindow(private val account:String,private val until:Long){
        fun valid(c:Context)=android.os.SystemClock.elapsedRealtime()<until &&
            expiry(c)>System.currentTimeMillis() && prefs(c).getString("account","")==account
    }
    internal fun checkManual(c:Context):ManualWindow? {
        val credential=synchronized(lock){prefs(c).getString("key","").orEmpty() to prefs(c).getString("account","").orEmpty()}
        if(credential.first.isEmpty() || credential.second.isEmpty())return null
        val reply=request("/api/mini/subscription?capabilities=diagnostics",credential.first)
        return synchronized(lock){
            val p=prefs(c)
            val same=p.getString("key","")==credential.first && p.getString("account","")==credential.second &&
                reply.opt("accountId")==credential.second
            if(same)p.edit().putBoolean("liveReports",reply.optBoolean("liveReports")).apply()
            val now=System.currentTimeMillis()
            val end=minOf(expiry(c),reply.optLong("expiresAt",0))
            if(MiniMasterAccess.permits(reply.opt("manualDiagnostics")==true,reply.opt("active")==true,same,now,end))
                ManualWindow(credential.second,android.os.SystemClock.elapsedRealtime()+minOf(300_000L,end-now))
            else null
        }
    }
    private fun activeOwner(c:Context,owner:String)=owner.isNotBlank() && owner==account(c) && expiry(c)>System.currentTimeMillis()
    internal fun driverCache(c:Context,owner:String,kind:VehicleKind):List<MiniGarageCard> =
        if(!activeOwner(c,owner))emptyList() else garageMemory.cached(owner,kind,android.os.SystemClock.elapsedRealtime())
    internal fun driverCardCurrent(c:Context,card:MiniGarageCard):Boolean =
        card in driverCache(c,card.owner,if(card.trailer)VehicleKind.TRAILER else VehicleKind.TRUCK)
    internal fun driverGarage(c:Context,owner:String,kind:VehicleKind):MiniGaragePage {
        if(owner.isBlank()||account(c)!=owner)return MiniGaragePage(emptyList(),true)
        val token=garageMemory.begin(kind)
        val result=try{garage(c,kind)}catch(e:Exception){
            if(e is java.util.concurrent.CancellationException)throw e
            val rows=garageMemory.failure(owner,kind,token,android.os.SystemClock.elapsedRealtime(),e)
            return MiniGaragePage(if(activeOwner(c,owner))rows else emptyList(),true)
        }
        if(!activeOwner(c,owner))return MiniGaragePage(emptyList(),true)
        return MiniGaragePage(garageMemory.update(owner,kind,token,android.os.SystemClock.elapsedRealtime(),result),false)
    }
    fun garage(c:Context,kind:VehicleKind=VehicleKind.TRUCK):List<MiniGarageVehicle> {
        val credential=synchronized(lock){prefs(c).getString("key","").orEmpty() to account(c)}
        if(credential.first.isEmpty())return emptyList()
        val path=if(kind==VehicleKind.TRUCK)"/api/mini/garage" else "/api/mini/trailers"
        val rows=linkedMapOf<String,MiniGarageVehicle>()
        var offset=0
        while(true){
            val r=request(path+if(offset==0)"" else "?offset=$offset",credential.first,maxResponse=128000)
            val items=r.getJSONArray("items")
            require(items.length()<=100 && r.optString("accountId")==credential.second)
            synchronized(lock){
                require(prefs(c).getString("key","")==credential.first && account(c)==credential.second)
            }
            for(i in 0 until items.length()){
                val o=items.getJSONObject(i)
                val id=UUID.fromString(o.getString("id")).toString()
                fun value(k:String)=if(o.isNull(k))"" else o.getString(k).take(120)
                rows[id]=MiniGarageVehicle(id,value("brand"),value("model"),value("plate"),o.optInt("year").takeIf{it in 1900..2100})
            }
            if(r.isNull("nextOffset"))return rows.values.toList()
            require(items.length()==100 && r.getInt("nextOffset")==offset+100 && offset<100000)
            offset+=100
        }
    }
    fun orders(c:Context):List<MiniAssignedOrder>{
        val credential=synchronized(lock){prefs(c).getString("key","").orEmpty() to prefs(c).getString("account","").orEmpty()}
        if(credential.first.isEmpty())return emptyList()
        val r=request("/api/mini/orders",credential.first,maxResponse=100000)
        val items=r.getJSONArray("items")
        require(items.length()<=100&&r.optString("accountId")==credential.second)
        synchronized(lock){require(prefs(c).getString("key","")==credential.first&&prefs(c).getString("account","")==credential.second)}
        return (0 until items.length()).map{i->
            val o=items.getJSONObject(i);val id=o.getString("id");UUID.fromString(id)
            fun value(k:String)=if(o.isNull(k))"" else o.getString(k).take(120)
            MiniAssignedOrder(id,value("number"),value("brand"),value("model"),value("status"))
        }
    }
    // Explicit, account-bound read only. The server resolves the authorized asset.
    // No VIN or ECU serial search and no persistent cache of someone else's reports.
    fun historySummary(c:Context,scope:String,id:String):JSONObject{
        require(scope in listOf("vehicleId","trailerId","orderId"))
        require(UUID.fromString(id).toString()==id)
        val credential=synchronized(lock){prefs(c).getString("key","").orEmpty() to prefs(c).getString("account","").orEmpty()}
        require(credential.first.isNotEmpty() && credential.second.isNotEmpty())
        val response=request("/api/mini/history-summary?"+scope+"="+id,credential.first,maxResponse=512000)
        require(response.optString("accountId")==credential.second)
        require(response.optString("source")=="MANUAL_IMPORT" && response.optString("identity")=="DECLARED_CONTEXT_ONLY")
        require(response.getJSONArray("groups").length()<=20)
        synchronized(lock){
            require(prefs(c).getString("key","")==credential.first&&prefs(c).getString("account","")==credential.second)
        }
        return response
    }
    // Exact server material: no persistent copy, no fallback to another revision.
    internal fun mazPressureMaterial(c:Context):MiniServerMaterial {
        require(BuildConfig.MINI_PILOT_BUILD && BuildConfig.MINI_API_URL.startsWith("https://"))
        val credential=synchronized(lock){
            require(expiry(c)>System.currentTimeMillis())
            prefs(c).getString("key","").orEmpty() to prefs(c).getString("account","").orEmpty()
        }
        require(credential.first.matches(Regex("[0-9a-f]{64}")) && credential.second.isNotEmpty())
        val response=request("/api/mini/techbase/materials/"+MiniServerMaterial.ID+"/"+MiniServerMaterial.VERSION,
            credential.first,maxResponse=16384)
        require(response.getString("accountId")==credential.second)
        val m=response.getJSONObject("material")
        val figure=m.getJSONObject("illustratedMaterial")
        val notes=figure.getJSONObject("notes")
        val path=figure.getJSONArray("path")
        require(path.length()==3)
        val material=MiniServerMaterial(m.getString("id"),m.getString("version"),m.getString("audience"),
            figure.getString("status"),figure.getString("version"),m.getString("title"),m.getString("warning"),
            figure.getString("caption"),(0 until path.length()).map{path.getString(it)},
            listOf("purpose","placement","signal","checks").map{notes.getString(it)})
        synchronized(lock){
            require(prefs(c).getString("key","")==credential.first&&prefs(c).getString("account","")==credential.second&&
                expiry(c)>System.currentTimeMillis())
        }
        return material
    }
    internal fun sharedTechBaseFault(c:Context,maker:String,model:String,ecu:String,code:String,year:Int?):MiniSharedTechBaseMaterial{
        require(maker.length in 1..64 && model.length in 1..64)
        require(MiniSharedTechBaseMaterialRules.ecu.matches(ecu)&&MiniSharedTechBaseMaterialRules.code.matches(code))
        require(year==null||year in 1900..2100)
        val query=android.net.Uri.Builder().appendQueryParameter("make",maker).appendQueryParameter("model",model)
            .appendQueryParameter("ecu",ecu).appendQueryParameter("code",code).appendQueryParameter("version","r1")
            .apply{if(year!=null)appendQueryParameter("year",year.toString())}.build().encodedQuery
        return sharedTechBaseRead(c,maker,model,"/api/mini/techbase/fault?"+query,manualFault=true,requestedYear=year)
    }
    internal fun sharedPowerShiftNode(c:Context,node:MiniSharedPowerShiftNode):MiniSharedTechBaseMaterial =
        sharedTechBaseRead(c,MiniSharedPowerShiftNode.MAKE,MiniSharedPowerShiftNode.MODEL,
            "/api/mini/techbase/materials/"+node.materialId+"/r1",node.materialId)

    private fun sharedReaderCredential(c:Context,requirePilot:Boolean=true):Pair<String,String>{
        require((!requirePilot||BuildConfig.MINI_PILOT_BUILD) && BuildConfig.MINI_API_URL.startsWith("https://"))
        return synchronized(lock){
            require(expiry(c)>System.currentTimeMillis())
            val key=prefs(c).getString("key","").orEmpty()
            val account=prefs(c).getString("account","").orEmpty()
            require(key.matches(Regex("[0-9a-f]{64}"))&&account.isNotEmpty())
            key to account
        }
    }

    private fun requireSharedReaderCredential(c:Context,credential:Pair<String,String>)=synchronized(lock){
        require(expiry(c)>System.currentTimeMillis()&&prefs(c).getString("key","")==credential.first&&
            prefs(c).getString("account","")==credential.second)
    }

    internal fun sharedTechBaseOrientations(c:Context,maker:String,model:String):List<MiniSharedOrientation>{
        require(maker.length in 1..64&&model.length in 1..64)
        val credential=sharedReaderCredential(c)
        val query=android.net.Uri.Builder().appendQueryParameter("make",maker).appendQueryParameter("model",model)
            .build().encodedQuery
        val response=request("/api/mini/techbase/orientations?"+query,credential.first,maxResponse=32768)
        require(response.getString("accountId")==credential.second&&
            MiniSharedTechBaseMaterialRules.sameCatalogName(response.getString("make"),maker)&&
            MiniSharedTechBaseMaterialRules.sameCatalogName(response.getString("model"),model))
        val choices=miniSharedOrientationItems(response)
        requireSharedReaderCredential(c,credential)
        return choices
    }

    internal fun sharedTechBaseOrientation(c:Context,maker:String,model:String,choice:MiniSharedOrientation):MiniSharedTechBaseMaterial =
        sharedTechBaseRead(c,maker,model,"/api/mini/techbase/materials/"+choice.id+"/"+choice.version,choice.id)
            .also{require(it.svg.isNotEmpty())}

    internal fun sharedTechBaseCodes(c:Context,query:MiniDtcQuery,page:Int):MiniDtcResults {
        require(page in 1..10000&&query.valid())
        val credential=sharedReaderCredential(c)
        val params=android.net.Uri.Builder().apply {
            query.fields().forEach{(field,value)->appendQueryParameter(field,value)}
            appendQueryParameter("page",page.toString())
        }.build().encodedQuery
        val response=request("/api/mini/techbase/dtc?"+params,credential.first,maxResponse=256_000)
        require(response.getString("accountId")==credential.second&&response.getInt("page")==page)
        return readMiniDtcResults(response).also{requireSharedReaderCredential(c,credential)}
    }

    internal fun offlineTechBaseDtcPack(c:Context,scope:MiniOfflineDtcScope,online:Boolean,download:Boolean):MiniOfflineDtcPack? {
        val credential=sharedReaderCredential(c,requirePilot=false)
        val expiryAtRequest=expiry(c)
        val epoch=MiniOfflineDtcStore.epoch()
        val key=MiniOfflineDtcStore.key(scope,BuildConfig.MINI_API_URL,credential.second)
        val saved=MiniOfflineDtcStore.read(c,key,scope,credential.second,expiryAtRequest,System.currentTimeMillis())
        if(!online||(!download&&saved==null)){
            requireSharedReaderCredential(c,credential)
            require(expiry(c)==expiryAtRequest)
            return saved.takeIf{epoch==MiniOfflineDtcStore.epoch()}
        }
        try {
            val query=android.net.Uri.Builder().apply {
                scope.fields().forEach{(field,value)->appendQueryParameter(field,value)}
            }.build().encodedQuery
            val response=request("/api/mini/techbase/offline-dtc?"+query,credential.first,maxResponse=MINI_OFFLINE_DTC_BYTES)
            val pack=readMiniOfflineDtcPack(response,scope,credential.second,expiryAtRequest,System.currentTimeMillis())
            return synchronized(lock){
                requireSharedReaderCredential(c,credential)
                require(expiry(c)==expiryAtRequest)
                if(epoch!=MiniOfflineDtcStore.epoch())return@synchronized null
                check(MiniOfflineDtcStore.store(c,key,epoch,pack))
                pack
            }
        }catch(e:MiniHttpFailure){
            synchronized(lock){
                requireSharedReaderCredential(c,credential)
                if(epoch==MiniOfflineDtcStore.epoch()){
                    if(e.status in setOf(401,403))MiniOfflineDtcStore.clear(c)
                    else if(e.status in setOf(404,409))MiniOfflineDtcStore.store(c,key,epoch,null)
                }
            }
            throw e
        }
    }

    internal fun sharedTechBaseCodeMaterial(c:Context,id:String,version:String):MiniSharedTechBaseMaterial {
        require(MiniSharedTechBaseMaterialRules.id.matches(id)&&version=="r1")
        return sharedTechBaseRead(c,null,null,"/api/mini/techbase/materials/"+id+"/"+version,id)
    }

    internal fun sharedTechBaseStructure(c:Context):MiniFolderCatalog {
        val credential=sharedReaderCredential(c)
        val response=request("/api/mini/techbase/structure",credential.first,maxResponse=2_000_000)
        require(response.getString("accountId")==credential.second)
        return readMiniFolderCatalog(response).also{requireSharedReaderCredential(c,credential)}
    }

    internal fun sharedTechBaseFolderMaterial(c:Context,choice:MiniFolderMaterial):MiniSharedTechBaseMaterial {
        return sharedTechBaseCodeMaterial(c,choice.id,choice.version)
    }

    private fun sharedTechBaseRead(c:Context,maker:String?,model:String?,resource:String,expectedId:String?=null,
        manualFault:Boolean=false,requestedYear:Int?=null):MiniSharedTechBaseMaterial{
        val credential=sharedReaderCredential(c)
        fun current()=requireSharedReaderCredential(c,credential)
        val response=request(resource,credential.first,maxResponse=16384)
        require(response.getString("accountId")==credential.second)
        val m=response.getJSONObject("material")
        if(manualFault){
            // Fail closed on old servers or unexpected year scope instead of rendering a false exact result.
            fun readYear(obj:org.json.JSONObject,key:String):Int? {
                if(obj.isNull(key))return null
                return obj.get(key) as? Int?:throw IllegalArgumentException("Invalid year scope")
            }
            require(response.has("requestedYear")&&miniFaultYearResponseValid(response.getString("matchScope"),requestedYear,
                readYear(response,"requestedYear"),readYear(m,"modelYearFrom"),readYear(m,"modelYearTo"),m.getString("warning")))
        }
        val id=m.getString("id")
        require(expectedId==null||expectedId==id)
        require(MiniSharedTechBaseMaterialRules.id.matches(id)&&m.getString("audience")=="master"&&m.getString("version")=="r1")
        if(maker!=null&&model!=null){
            require(MiniSharedTechBaseMaterialRules.sameCatalogName(m.getString("vehicleMake"),maker))
            val models=m.getJSONArray("models")
            require(models.length()<=64&&(0 until models.length()).any{MiniSharedTechBaseMaterialRules.sameCatalogName(models.getString(it),model)})
        }else require(expectedId!=null)
        val figure=m.getJSONObject("illustratedMaterial")
        require(figure.getString("status")=="approved"&&figure.getString("version")=="r1")
        val path=figure.getJSONArray("path")
        require(path.length()==3)
        val notes=figure.getJSONObject("notes")
        val parameters=miniSharedParameters(m)
        current()
        val svg=if(!figure.isNull("placementSketch")&&figure.optString("placementSketch").isNotBlank()){
            try{
                val image=request("/api/mini/techbase/materials/"+id+"/r1/illustration",credential.first,maxResponse=80000)
                require(image.getString("accountId")==credential.second&&image.getString("id")==id&&
                    image.getString("version")=="r1"&&image.getString("format")=="svg-panels-v1")
                val parts=image.getJSONArray("svg")
                require(parts.length() in 1..4)
                (0 until parts.length()).map{parts.getString(it)}.also{require(it.all(MiniSharedTechBaseMaterialRules::validVector))}
            }catch(e:MiniHttpFailure){if(e.status==404)emptyList() else throw e}
        }else emptyList()
        current()
        return MiniSharedTechBaseMaterial(id,"r1",m.getString("title"),m.getString("warning"),figure.getString("caption"),
            (0 until 3).map{path.getString(it)},listOf("purpose","placement","signal","checks").map{notes.getString(it)},svg,parameters)
    }
    fun activate(c:Context,key:String):Boolean {
        if(!key.matches(Regex("[0-9a-f]{64}")))return false
        val r=request("/api/mini/subscription?capabilities=diagnostics",key)
        if(r.opt("active")!=true)return false
        val account=r.getString("accountId");UUID.fromString(account)
        val expiry=r.getLong("expiresAt")
        synchronized(lock){
            val p=prefs(c);val previous=p.getString("account","").orEmpty()
            if(previous.isNotEmpty()&&previous!=account&&outbox(c).length()>0)return false
            if(!p.edit().putString("account",account).putString("key",key).putLong("expiry",expiry).putBoolean("liveReports",r.optBoolean("liveReports")).commit())return false
            garageMemory.clear()
            if(previous!=account){
                p.edit().remove(CURSOR).remove("rejectedReports").remove("lastPrivateDelivery").apply()
                if(previous.isNotEmpty())MiniJourneys.forget(c,previous)
            }
            MiniOfflineDtcStore.clear(c)
        }
        schedule(c);return true
    }
    // Never transfer unsent history to a different account.
    fun unlink(c:Context):Boolean=synchronized(lock){
        if(outbox(c).length()>0)return@synchronized false
        garageMemory.clear()
        prefs(c).edit().remove(CURSOR).remove("rejectedReports").remove("lastPrivateDelivery").apply()
        MiniJourneys.forget(c,account(c))
        prefs(c).edit().remove("account").remove("key").remove("expiry").remove("liveReports").commit().also{if(it)MiniOfflineDtcStore.clear(c)}
    }
    enum class Saved { QUEUED, NOT_LINKED, EXPIRED, FULL_OR_INVALID }
    fun save(c:Context,id:String,observedAt:Long,kind:VehicleKind,route:AutocomRecordedRoute,format:AutocomRecordedFormat,
        origin:MiniCaptureOrigin,maker:String,model:String,block:String,part:String,result:AutocomRecordedResult,point:MiniReportPoint?,garageVehicleId:String?=null,diagnosticOrderId:String?=null,garageTrailerId:String?=null,diagnosticEvidence:MiniImportedDmEvidence?=null,liveAccount:String?=null):Saved {
        val saved=synchronized(lock){
            val p=prefs(c);val account=p.getString("account","").orEmpty()
            if(account.isEmpty() || (liveAccount!=null && liveAccount!=account))return@synchronized Saved.NOT_LINKED
            if(observedAt>expiry(c))return@synchronized Saved.EXPIRED
            fun clean(v:String)=v.trim().take(120).filterNot{it.isISOControl()}
            if(result.details.size>2048||result.details.any{it.length>8192}||route.kind!=kind||
                format !in AutocomRecordedRouter.formats(route)||observedAt<0||
                (point!=null&&kotlin.math.abs(point.capturedAt-observedAt)>30*60000L))return@synchronized Saved.FULL_OR_INVALID
            val data=JSONObject().put("id",id).put("accountId",account)
                .put("observedAt",observedAt).put("vehicle",kind.name).put("maker",clean(maker)).put("model",clean(model))
                .put("blockLabel",clean(block).ifBlank{"Неизвестный блок"}).put("part",clean(part))
                .put("route",route.name).put("format",format.name).put("origin",origin.name)
                .put("outcome",result.outcome.name).put("kind",if(liveAccount==null)"OFFLINE_IMPORT" else "LIVE_READ").put("apkVersion",BuildConfig.VERSION_CODE)
                .put("details",JSONArray(result.details))
                .put("location",point?.let{JSONObject().put("lat",it.lat).put("lon",it.lon)
                    .put("capturedAt",it.capturedAt).put("accuracyM",it.accuracyM)}?:JSONObject.NULL)
            if(diagnosticEvidence!=null){
                val expected=if(diagnosticEvidence.dm.kind==TruckDmKind.ACTIVE)AutocomRecordedFormat.J1939_DM1 else AutocomRecordedFormat.J1939_DM2
                if(format!=expected || result.outcome!=AutocomRecordedOutcome.DECODED)return@synchronized Saved.FULL_OR_INVALID
                val structured=diagnosticEvidence.payload(observedAt,origin,block,part)?:return@synchronized Saved.FULL_OR_INVALID
                data.put("diagnosticEvidence",structured)
            }
            if(listOf(garageVehicleId,diagnosticOrderId,garageTrailerId).count{it!=null}>1)return@synchronized Saved.FULL_OR_INVALID
            if(garageTrailerId!=null){
                if(kind!=VehicleKind.TRAILER||runCatching{UUID.fromString(garageTrailerId)}.isFailure)return@synchronized Saved.FULL_OR_INVALID
                data.put("garageTrailerId",garageTrailerId)
            }
            if(diagnosticOrderId!=null){
                if(garageVehicleId!=null||runCatching{UUID.fromString(diagnosticOrderId)}.isFailure)return@synchronized Saved.FULL_OR_INVALID
                data.put("diagnosticOrderId",diagnosticOrderId)
            }
            if(garageVehicleId!=null){
                if(kind!=VehicleKind.TRUCK||runCatching{UUID.fromString(garageVehicleId)}.isFailure)return@synchronized Saved.FULL_OR_INVALID
                data.put("garageVehicleId",garageVehicleId)
            }
            if(data.toString().toByteArray(Charsets.UTF_8).size>470000)return@synchronized Saved.FULL_OR_INVALID
            val out=outbox(c)
            if((0 until out.length()).any{out.getJSONObject(it).optString("id")==id})return@synchronized Saved.QUEUED
            if(out.length()>=100)return@synchronized Saved.FULL_OR_INVALID
            out.put(data)
            val encoded=out.toString()
            if(encoded.toByteArray(Charsets.UTF_8).size>8_000_000||!p.edit().putString("outbox",encoded).commit())
                return@synchronized Saved.FULL_OR_INVALID
            Saved.QUEUED
        }
        if(saved==Saved.QUEUED)schedule(c)
        return saved
    }
    fun schedule(c:Context){
        if(!linked(c)||BuildConfig.MINI_API_URL.isBlank())return
        MiniJourneys.schedule(c)
        runCatching{
            val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val manager=WorkManager.getInstance(c)
            manager.enqueueUniqueWork(WORK,ExistingWorkPolicy.KEEP,OneTimeWorkRequestBuilder<MiniPrivateWorker>()
                .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
            manager.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<MiniPrivateWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
        }
    }
    fun transfer(c:Context,stopped:()->Boolean):Boolean=synchronized(transferLock){deliver(c,stopped)}
    private fun deliver(c:Context,stopped:()->Boolean):Boolean {
        val key=synchronized(lock){prefs(c).getString("key","").orEmpty()}
        if(key.isEmpty())return true
        val info=try{request("/api/mini/subscription?capabilities=diagnostics",key)}catch(e:MiniHttpFailure){
            synchronized(lock){if(e.status in setOf(401,403)&&prefs(c).getString("key","")==key){
                garageMemory.clear()
                MiniOfflineDtcStore.clear(c)
            }}
            throw e
        }
        synchronized(lock){
            val p=prefs(c)
            if(p.getString("key","")!=key||p.getString("account","")!=info.optString("accountId"))return false
            if(!p.edit().putLong("expiry",info.getLong("expiresAt")).putBoolean("liveReports",info.optBoolean("liveReports")).commit())return false
            if(info.opt("active")!=true){
                garageMemory.clear()
                MiniOfflineDtcStore.clear(c)
            }
        }
        val events=synchronized(lock){
            if(prefs(c).getString("key","")!=key)return false
            val rows=outbox(c)
            miniDeliveryBatch(List(rows.length()){rows.getJSONObject(it)},prefs(c).getString(CURSOR,null),15){it.getString("id")}
        }
        for(event in events){
            val id=event.getString("id")
            val account=event.getString("accountId")
            fun current()=prefs(c).getString("key","")==key && prefs(c).getString("account","")==account
            if(stopped()||!synchronized(lock){current()})return false
            val accepted=try{
                val reply=request("/api/mini/private-reports",key,event)
                if(reply.optString("accepted")!=id)return false
                true
            }catch(e:MiniHttpFailure){
                if(!miniRecordRejected(e.status))throw e
                false
            }
            synchronized(lock){
                if(!current())return false
                val p=prefs(c)
                val failed=p.getStringSet("rejectedReports",emptySet()).orEmpty()
                if(!accepted){
                    // An unaccepted report is never discarded or reassigned.
                    if(!p.edit().putString(CURSOR,id).putStringSet("rejectedReports",failed+id).commit())return false
                }else{
                    val out=outbox(c);val next=JSONArray()
                    for(i in 0 until out.length()){val row=out.getJSONObject(i);if(row.optString("id")!=id)next.put(row)}
                    val edit=p.edit().putString("outbox",next.toString()).putStringSet("rejectedReports",failed-id)
                        .putLong("lastPrivateDelivery",System.currentTimeMillis())
                    if(next.length()==0||p.getString(CURSOR,null)==id)edit.remove(CURSOR)
                    if(!edit.commit())return false
                }
            }
        }
        return pending(c)==0
    }
}
class MiniPrivateWorker(context:Context,params:WorkerParameters):Worker(context,params){
    override fun doWork():Result=try{
        if(MiniPrivateHistory.transfer(applicationContext){isStopped})Result.success() else Result.retry()
    }catch(_:Exception){Result.retry()}
}
