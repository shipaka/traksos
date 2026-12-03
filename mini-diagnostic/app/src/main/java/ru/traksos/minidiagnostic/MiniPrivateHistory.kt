package ru.traksos.minidiagnostic

import android.content.Context
import androidx.work.*
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

data class MiniAssignedOrder(val id:String,val number:String,val brand:String,val model:String,val status:String)
data class MiniGarageVehicle(val id:String,val brand:String,val model:String,val plate:String)
data class MiniReportPoint(val lat:Double,val lon:Double,val capturedAt:Long,val accuracyM:Double)
object MiniPrivateHistory {
    private val lock=Any()
    private val lifecycle=ReentrantLock()
    private const val ACK_ACCOUNT="report_ack_account_v1"
    private const val ACK_IDS="report_ack_ids_v1"
    private const val WORK="mini-private-history-upload"
    private const val PERIODIC="mini-private-history-periodic"
    private fun prefs(c:Context)=c.applicationContext.getSharedPreferences("mini_private_history_v1",Context.MODE_PRIVATE)
    fun expiry(c:Context)=prefs(c).getLong("expiry",0)
    fun linked(c:Context)=prefs(c).getString("account","").orEmpty().isNotEmpty()
    fun pending(c:Context)=synchronized(lock){outbox(c).length()}
    private fun outbox(c:Context)=JSONArray(prefs(c).getString("outbox","[]")?:"[]")
    // Called with lock held. Never infer ACKs from a missing outbox entry.
    private fun receipts(c:Context,account:String):List<String>{
        val p=prefs(c)
        val bound=p.getString(ACK_ACCOUNT,null)
        val raw=p.getString(ACK_IDS,null)
        if(bound==null&&raw==null)return emptyList()
        require(bound==account&&raw!=null&&raw.length<=200_000)
        val rows=JSONArray(raw)
        require(rows.length()<=MiniReportAckLedger.MAX_RECEIPTS)
        val ids=(0 until rows.length()).map{rows.get(it) as? String?:error("mini_ack_invalid")}
        require(MiniReportAckLedger.valid(account,ids))
        return ids
    }
    private fun vaultPresent(c:Context)=runCatching{MiniAnnotationVault.hasLocalState(c)}.getOrDefault(true)
    // Candidate annotation worker provider. The lifecycle lease fences local
    // activation/unlink/rotation through the network attempt and durable CAS.
    // No registration here; inactive when no vault was explicitly enrolled.
    internal fun annotationSessions(c:Context)=MiniAnnotationSessionProvider{action->
        if(!lifecycle.tryLock())return@MiniAnnotationSessionProvider MiniAnnotationSyncResult.RETRY
        try{
            val credential=synchronized(lock){
                val p=prefs(c)
                MiniAnnotationCredential(p.getString("account","").orEmpty(),p.getString("key","").orEmpty())
            }
            if(!MiniAnnotationTransportPolicy.validCredential(credential)||!vaultPresent(c))
                return@MiniAnnotationSessionProvider MiniAnnotationSyncResult.INACTIVE
            val session=object:MiniAnnotationSession{
                override val credential=credential
                override fun stillCurrent():Boolean=synchronized(lock){
                    val p=prefs(c)
                    p.getString("account","")==credential.accountId&&p.getString("key","")==credential.key
                }
                override fun acknowledgedReports():Set<String> =synchronized(lock){
                    check(stillCurrent());receipts(c,credential.accountId).toSet()
                }
            }
            action(session)
        }finally{lifecycle.unlock()}
    }
    // Local capture also uses the shared lifecycle lock, including first
    // enrollment when no annotation vault exists yet. The explicit history reader
    // receives the credential only inside this lease.
    internal fun annotationLocalSessions(c:Context)=MiniLocalSessionProvider{action->
        if(!lifecycle.tryLock())return@MiniLocalSessionProvider MiniLocalResult(MiniLocalCode.BUSY)
        try{
            val credential=synchronized(lock){
                val p=prefs(c)
                MiniAnnotationCredential(p.getString("account","").orEmpty(),p.getString("key","").orEmpty())
            }
            if(!MiniAnnotationTransportPolicy.validCredential(credential))
                return@MiniLocalSessionProvider MiniLocalResult(MiniLocalCode.INACTIVE)
            val session=object:MiniLocalSession{
                override val accountId=credential.accountId
                override fun stillCurrent():Boolean=synchronized(lock){
                    val p=prefs(c)
                    p.getString("account","")==accountId&&p.getString("key","")==credential.key&&
                        p.getLong("expiry",0)>System.currentTimeMillis()
                }
                override fun reportAcknowledged(reportId:String):Boolean=synchronized(lock){
                    check(stillCurrent());reportId in receipts(c,accountId)
                }
                override fun historyCredential():MiniAnnotationCredential?=synchronized(lock){
                    if(stillCurrent())credential else null
                }
                override fun knowsReport(reportId:String):Boolean=synchronized(lock){
                    check(stillCurrent())
                    if(reportId in receipts(c,accountId))return@synchronized true
                    val rows=outbox(c)
                    require(rows.length()<=100)
                    val matches=(0 until rows.length()).map{rows.getJSONObject(it)}.filter{it.optString("id")==reportId}
                    matches.size==1&&matches[0].optString("accountId")==accountId
                }
            }
            if(!session.stillCurrent())MiniLocalResult(MiniLocalCode.INACTIVE) else action(session)
        }finally{lifecycle.unlock()}
    }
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
            if(conn.responseCode!=200)throw IllegalStateException("Mini subscription request failed")
            return conn.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream();val b=ByteArray(512)
                while(true){val n=stream.read(b);if(n<0)break;if(n==0||out.size()+n>maxResponse)throw IllegalArgumentException("response");out.write(b,0,n)}
                JSONObject(out.toString("UTF-8"))
            }
        }finally{conn.disconnect()}
    }
    // Fetch only on explicit action; do not retain other users' garage data on disk.
    fun garage(c:Context,kind:VehicleKind=VehicleKind.TRUCK):List<MiniGarageVehicle>{
        val credential=synchronized(lock){prefs(c).getString("key","").orEmpty() to prefs(c).getString("account","").orEmpty()}
        if(credential.first.isEmpty())return emptyList()
        val r=request(if(kind==VehicleKind.TRUCK)"/api/mini/garage" else "/api/mini/trailers",credential.first,maxResponse=100000)
        val items=r.getJSONArray("items")
        require(items.length()<=100 && r.optString("accountId")==credential.second)
        synchronized(lock){
            require(prefs(c).getString("key","")==credential.first&&prefs(c).getString("account","")==credential.second)
        }
        return (0 until items.length()).map{i->
            val o=items.getJSONObject(i);val id=o.getString("id");UUID.fromString(id)
            fun value(k:String)=if(o.isNull(k))"" else o.getString(k).take(120)
            MiniGarageVehicle(id,value("brand"),value("model"),value("plate"))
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
    fun activate(c:Context,key:String):Boolean {
        if(!key.matches(Regex("[0-9a-f]{64}")))return false
        val r=request("/api/mini/subscription",key)
        if(r.opt("active")!=true)return false
        val account=r.getString("accountId");UUID.fromString(account)
        val expiry=r.getLong("expiresAt")
        if(!MiniAnnotationTransportPolicy.uuid(account)||!lifecycle.tryLock())return false
        try{
            synchronized(lock){
                val p=prefs(c);val previous=p.getString("account","").orEmpty()
                if(previous!=account&&(outbox(c).length()>0||vaultPresent(c)))return false
                val edit=p.edit().putString("account",account).putString("key",key).putLong("expiry",expiry)
                if(previous!=account)edit.remove(ACK_ACCOUNT).remove(ACK_IDS)
                if(!edit.commit())return false
            }
        }finally{lifecycle.unlock()}
        schedule(c);return true
    }
    // Until reviewed vault disposal exists, even an empty enrolled vault
    // blocks account unlink/switch. A busy annotation lease also blocks it.
    fun unlink(c:Context):Boolean{
        if(!lifecycle.tryLock())return false
        try{
            return synchronized(lock){
                if(outbox(c).length()>0||vaultPresent(c))return@synchronized false
                prefs(c).edit().remove("account").remove("key").remove("expiry")
                    .remove(ACK_ACCOUNT).remove(ACK_IDS).commit()
            }
        }finally{lifecycle.unlock()}
    }
    enum class Saved { QUEUED, NOT_LINKED, EXPIRED, FULL_OR_INVALID }
    fun save(c:Context,id:String,observedAt:Long,kind:VehicleKind,route:AutocomRecordedRoute,format:AutocomRecordedFormat,
        origin:MiniCaptureOrigin,maker:String,model:String,block:String,part:String,result:AutocomRecordedResult,point:MiniReportPoint?,garageVehicleId:String?=null,diagnosticOrderId:String?=null,garageTrailerId:String?=null):Saved {
        val saved=synchronized(lock){
            val p=prefs(c);val account=p.getString("account","").orEmpty()
            if(account.isEmpty())return@synchronized Saved.NOT_LINKED
            if(observedAt>expiry(c))return@synchronized Saved.EXPIRED
            fun clean(v:String)=v.trim().take(120).filterNot{it.isISOControl()}
            if(result.details.size>2048||result.details.any{it.length>8192}||route.kind!=kind||
                format !in AutocomRecordedRouter.formats(route)||observedAt<0||
                (point!=null&&kotlin.math.abs(point.capturedAt-observedAt)>30*60000L))return@synchronized Saved.FULL_OR_INVALID
            val data=JSONObject().put("id",id).put("accountId",account)
                .put("observedAt",observedAt).put("vehicle",kind.name).put("maker",clean(maker)).put("model",clean(model))
                .put("blockLabel",clean(block).ifBlank{"Неизвестный блок"}).put("part",clean(part))
                .put("route",route.name).put("format",format.name).put("origin",origin.name)
                .put("outcome",result.outcome.name).put("kind","OFFLINE_IMPORT").put("apkVersion",BuildConfig.VERSION_CODE)
                .put("details",JSONArray(result.details))
                .put("location",point?.let{JSONObject().put("lat",it.lat).put("lon",it.lon)
                    .put("capturedAt",it.capturedAt).put("accuracyM",it.accuracyM)}?:JSONObject.NULL)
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
        runCatching{
            val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val manager=WorkManager.getInstance(c)
            manager.enqueueUniqueWork(WORK,ExistingWorkPolicy.KEEP,OneTimeWorkRequestBuilder<MiniPrivateWorker>()
                .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
            manager.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<MiniPrivateWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
        }
    }
    fun transfer(c:Context,stopped:()->Boolean):Boolean {
        val key=synchronized(lock){prefs(c).getString("key","").orEmpty()}
        if(key.isEmpty())return true
        val info=request("/api/mini/subscription",key)
        synchronized(lock){
            val p=prefs(c)
            if(p.getString("key","")!=key||p.getString("account","")!=info.optString("accountId"))return false
            if(!p.edit().putLong("expiry",info.getLong("expiresAt")).commit())return false
        }
        repeat(15){
            if(stopped())return false
            val event=synchronized(lock){
                if(prefs(c).getString("key","")!=key)return false
                outbox(c).optJSONObject(0)
            }?:return true
            val id=event.getString("id")
            val reply=request("/api/mini/private-reports",key,event)
            if(reply.opt("accepted")!=id)return false
            synchronized(lock){
                val p=prefs(c);val account=event.getString("accountId")
                if(p.getString("account","")!=account||p.getString("key","")!=key)return false
                val out=outbox(c);val next=JSONArray()
                val matches=(0 until out.length()).map{out.getJSONObject(it)}.filter{it.optString("id")==id}
                if(matches.size!=1||matches[0].toString()!=event.toString())return false
                val ack=MiniReportAckLedger.record(account,receipts(c,account),id,reply.opt("accepted"))
                    ?:return false
                for(i in 0 until out.length()){val row=out.getJSONObject(i);if(row.optString("id")!=id)next.put(row)}
                // One synchronous preferences commit: no removal without receipt.
                if(!p.edit().putString("outbox",next.toString()).putString(ACK_ACCOUNT,account)
                        .putString(ACK_IDS,JSONArray(ack).toString()).commit())return false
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
