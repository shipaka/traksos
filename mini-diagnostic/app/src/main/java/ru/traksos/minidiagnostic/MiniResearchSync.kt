package ru.traksos.minidiagnostic

import android.content.Context
import androidx.work.*
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit

object MiniResearchSync {
    private const val WORK="mini-research-upload"
    private const val PERIODIC="mini-research-periodic"
    fun prefs(c:Context)=c.applicationContext.getSharedPreferences("mini_research_queue_v1",Context.MODE_PRIVATE)
    fun configured(c:Context)=BuildConfig.MINI_API_URL.isNotBlank() && token(c).matches(Regex("[0-9a-f]{64}"))
    fun token(c:Context)=prefs(c).getString("uploadKey","").orEmpty()
    fun event(row:MiniGapEntry,count:Int):JSONObject {
        val k=row.key
        return JSONObject().put("id",UUID.randomUUID().toString()).put("vehicle",k.vehicle.name)
            .put("route",k.route.name).put("format",k.format.name).put("origin",k.origin.name)
            .put("reason",k.reason.name).put("maker",k.manufacturer).put("part",k.part)
            .put("hw",k.hardware).put("sw",k.software).put("tokenKind",k.tokenKind.name).put("token",k.token)
            .put("occurrences",count).put("apkVersion",BuildConfig.VERSION_CODE)
    }
    fun outbox(c:Context)=JSONArray(prefs(c).getString("outbox","[]")?:"[]")
    fun pending(c:Context)=runCatching{outbox(c).length()}.getOrDefault(0)
    // User explicitly enables submission by entering the administrator-issued key.
    fun enable(c:Context,key:String):Boolean{
        if(BuildConfig.MINI_API_URL.isBlank()||!key.matches(Regex("[0-9a-f]{64}")))return false
        synchronized(MiniGapStore.lock){
            val p=prefs(c)
            val out=runCatching{outbox(c)}.getOrNull()?:return false
            if(!p.getBoolean("researchEnrolled",false)){
                val rows=runCatching{MiniGapStore(c).readStrict()}.getOrNull()?:return false
                if(out.length()+rows.size>1000)return false
                rows.forEach{out.put(event(it,it.occurrences))}
            }
            if(!p.edit().putString("uploadKey",key).putBoolean("researchEnrolled",true).putBoolean("uploadEnabled",true)
                    .putString("outbox",out.toString()).commit())return false
        }
        schedule(c);return true
    }
    fun enabled(c:Context)=configured(c)&&prefs(c).getBoolean("uploadEnabled",false)
    fun disable(c:Context){
        synchronized(MiniGapStore.lock){prefs(c).edit().putBoolean("uploadEnabled",false).commit()}
        WorkManager.getInstance(c).cancelUniqueWork(WORK)
        WorkManager.getInstance(c).cancelUniqueWork(PERIODIC)
    }
    fun schedule(c:Context){
        if(!enabled(c))return
        runCatching { enqueue(c) }
    }
    private fun enqueue(c:Context){
        val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val manager=WorkManager.getInstance(c)
        manager.enqueueUniqueWork(WORK,ExistingWorkPolicy.KEEP,OneTimeWorkRequestBuilder<MiniResearchWorker>()
            .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
        manager.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<MiniResearchWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build())
    }
}
class MiniResearchWorker(context:Context,params:WorkerParameters):Worker(context,params){
    override fun doWork():Result {
        val c=applicationContext
        repeat(30){
            if(isStopped||!MiniResearchSync.enabled(c))return Result.success()
            val key=MiniResearchSync.token(c)
            val event=synchronized(MiniGapStore.lock){MiniResearchSync.outbox(c).optJSONObject(0)}?:return Result.success()
            val id=event.getString("id")
            val conn=(URL(BuildConfig.MINI_API_URL+"/api/mini/research/events").openConnection() as HttpURLConnection)
            try{
                conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=10000
                conn.requestMethod="POST";conn.doOutput=true
                conn.setRequestProperty("Content-Type","application/json")
                conn.setRequestProperty("X-Mini-Research-Key",key)
                conn.outputStream.use{it.write(event.toString().toByteArray(Charsets.UTF_8))}
                if(conn.responseCode!=200)return Result.retry()
                val response=conn.inputStream.use{stream->
                    val bytes=ByteArray(512);val out=java.io.ByteArrayOutputStream()
                    while(true){val n=stream.read(bytes);if(n<0)break;if(n==0||out.size()+n>4096)return Result.retry();out.write(bytes,0,n)}
                    JSONObject(out.toString("UTF-8"))
                }
                if(response.optString("accepted")!=id)return Result.retry()
                synchronized(MiniGapStore.lock){
                    val old=MiniResearchSync.outbox(c);val next=JSONArray()
                    for(i in 0 until old.length()){val row=old.getJSONObject(i);if(row.optString("id")!=id)next.put(row)}
                    if(!MiniResearchSync.prefs(c).edit().putString("outbox",next.toString()).commit())return Result.retry()
                }
            }catch(_:Exception){return Result.retry()}finally{conn.disconnect()}
        }
        return if(MiniResearchSync.pending(c)>0)Result.retry() else Result.success()
    }
}
