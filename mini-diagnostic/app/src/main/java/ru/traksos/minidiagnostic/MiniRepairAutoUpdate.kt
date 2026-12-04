package ru.traksos.minidiagnostic

import android.content.Context
import androidx.work.*
import java.util.concurrent.TimeUnit

internal object MiniRepairAutoPolicy {
    fun allowed(channel:Boolean,consent:Boolean,credential:Boolean,stopped:Boolean=false)=channel&&consent&&credential&&!stopped
}
internal object MiniRepairAutoUpdate {
    const val PREFS="mini_repair_auto_v1"
    private const val PERIODIC="mini-repair-auto-periodic"
    private const val NOW="mini-repair-auto-now"
    fun prefs(c:Context)=c.applicationContext.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
    fun optedIn(c:Context)=prefs(c).getBoolean("enabled",false)
    fun unmetered(c:Context)=prefs(c).getBoolean("unmetered",true)
    fun generation(c:Context)=prefs(c).getLong("generation",0L)
    // Called on the UI thread; never read the encrypted key on this path.
    // Opt-out invalidates even a currently executing worker's installation guard.
    fun configure(c:Context,enabled:Boolean,wifiOnly:Boolean){
        val p=prefs(c)
        p.edit().putBoolean("enabled",enabled).putBoolean("unmetered",wifiOnly)
            .putLong("generation",generation(c)+1).apply()
        val manager=WorkManager.getInstance(c)
        manager.cancelUniqueWork(NOW)
        manager.cancelUniqueWork(PERIODIC)
        if(enabled)schedule(c,true)
    }
    fun schedule(c:Context,immediate:Boolean=false){
        if(!MiniRepairDownload.enabled()||!optedIn(c))return
        runCatching{
            val constraints=Constraints.Builder().setRequiredNetworkType(if(unmetered(c))NetworkType.UNMETERED else NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true).setRequiresStorageNotLow(true).build()
            val m=WorkManager.getInstance(c)
            m.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<MiniRepairAutoWorker>(12,TimeUnit.HOURS)
                    .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.MINUTES).build())
            if(immediate)m.enqueueUniqueWork(NOW,ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<MiniRepairAutoWorker>().setConstraints(constraints)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.MINUTES).build())
        }
    }
    fun status(c:Context,value:String,generation:Long){
        if(optedIn(c)&&generation(c)==generation)
            prefs(c).edit().putString("lastStatus",value).putLong("lastCheck",System.currentTimeMillis()).apply()
    }
}
class MiniRepairAutoWorker(c:Context,p:WorkerParameters):Worker(c,p){
    override fun doWork():Result {
        val c=applicationContext
        val g=MiniRepairAutoUpdate.generation(c)
        fun active()=MiniRepairAutoPolicy.allowed(MiniRepairDownload.enabled(),MiniRepairAutoUpdate.optedIn(c),
            MiniRepairAutoUpdate.generation(c)==g,isStopped)
        if(!active())return Result.success()
        val key=MiniRepairCredential.read(c)
        if(key==null){
            MiniRepairAutoUpdate.status(c,"KEY_REQUIRED",g)
            return Result.success()
        }
        return try{
            MiniRepairLocal.update(c,key,::active)
            MiniRepairAutoUpdate.status(c,"CHECKED",g)
            Result.success()
        }catch(_:Exception){
            if(!active())Result.success()else{
                MiniRepairAutoUpdate.status(c,"UNAVAILABLE",g)
                // Periodic work will try again; bounded retry for transient failures.
                if(runAttemptCount>=2)Result.success()else Result.retry()
            }
        }
    }
}
