package ru.traksos.minidiagnostic

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ListenableWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerFactory
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

internal class MiniAnnotationAndroidStore(context:Context):MiniAnnotationReceiptStore {
    private val c=context.applicationContext
    override fun read(accountId:String)=MiniAnnotationVault.read(c,accountId)
    override fun compareAndSet(accountId:String,revision:String,queue:MiniAnnotationQueueState,
        photos:Map<String,ByteArray>)=MiniAnnotationVault.compareAndSet(c,accountId,revision,queue,photos)
    override fun compareAndSetAccepted(accountId:String,revision:String,command:MiniAnnotationNext.Append,ackId:String)=
        MiniAnnotationVault.compareAndSetAccepted(c,accountId,revision,command,ackId)
}

// No default reflective constructor: the app must explicitly configure a
// factory with the real shared lifecycle lease and durable report ACK ledger.
internal class MiniAnnotationWorker(context:Context,params:WorkerParameters,
    private val sync:MiniAnnotationSync):Worker(context,params) {
    override fun doWork():Result=when(sync.drain{isStopped}){
        MiniAnnotationSyncResult.IDLE,MiniAnnotationSyncResult.BLOCKED,
        MiniAnnotationSyncResult.INACTIVE->Result.success()
        MiniAnnotationSyncResult.LOCAL_FAILURE->Result.failure()
        MiniAnnotationSyncResult.PROGRESSED,MiniAnnotationSyncResult.RETRY,
        MiniAnnotationSyncResult.WAIT_REPORT->Result.retry()
    }
}
internal class MiniAnnotationWorkerFactory(
    private val sessionsFor:(Context)->MiniAnnotationSessionProvider,
    private val enabled:(Context)->Boolean
):WorkerFactory(){
    override fun createWorker(appContext:Context,workerClassName:String,
        workerParameters:WorkerParameters):ListenableWorker?{
        if(workerClassName!=MiniAnnotationWorker::class.java.name)return null
        val context=appContext.applicationContext
        val transport=MiniAnnotationTransport()
        val sync=MiniAnnotationSync(sessionsFor(context),MiniAnnotationAndroidStore(context),
            MiniAnnotationSender{credential,command,bytes,current->
                transport.send(credential,command,bytes,current)
            }){enabled(context)}
        return MiniAnnotationWorker(context,workerParameters,sync)
    }
}
internal object MiniAnnotationScheduling {
    private const val IMMEDIATE="mini-annotation-sync-v1"
    private const val PERIODIC="mini-annotation-sync-periodic-v1"
    // Call only after explicit feature enablement and verified factory setup.
    // No photo, comment, report ID, account ID or credential in WorkData.
    fun schedule(context:Context,configured:Boolean):Boolean{
        if(!configured||MiniAnnotationTransportPolicy.origin(BuildConfig.MINI_API_URL)==null)return false
        return runCatching{
            val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val manager=WorkManager.getInstance(context.applicationContext)
            manager.enqueueUniqueWork(IMMEDIATE,ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<MiniAnnotationWorker>().setConstraints(constraints)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
            manager.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<MiniAnnotationWorker>(15,TimeUnit.MINUTES)
                    .setConstraints(constraints)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build())
            true
        }.getOrDefault(false)
    }
    // Cancellation does not establish that an in-flight HTTP write was not
    // committed. Keep pending snapshots and wait for the real lifecycle lease.
    fun cancel(context:Context){
        val manager=WorkManager.getInstance(context.applicationContext)
        manager.cancelUniqueWork(IMMEDIATE);manager.cancelUniqueWork(PERIODIC)
    }
}
