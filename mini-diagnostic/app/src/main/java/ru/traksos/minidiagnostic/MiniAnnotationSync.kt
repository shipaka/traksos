package ru.traksos.minidiagnostic

import java.util.concurrent.locks.ReentrantLock

internal enum class MiniAnnotationSyncResult {
    IDLE, PROGRESSED, RETRY, WAIT_REPORT, BLOCKED, LOCAL_FAILURE, INACTIVE
}

// The real implementation must acquire the same account lifecycle lock used
// by MiniPrivateHistory activation/unlink/credential rotation and hold the
// lease through network and durable ACK commit. Do not infer report acceptance
// from absence of a local private-history outbox record.
internal interface MiniAnnotationSession {
    val credential:MiniAnnotationCredential
    fun stillCurrent():Boolean
    fun acknowledgedReports():Set<String>
}
internal fun interface MiniAnnotationSessionProvider {
    fun withLease(action:(MiniAnnotationSession)->MiniAnnotationSyncResult):MiniAnnotationSyncResult
}
internal interface MiniAnnotationSyncStore {
    fun read(accountId:String):MiniAnnotationVaultSnapshot
    fun compareAndSet(accountId:String,revision:String,
        queue:MiniAnnotationQueueState,photos:Map<String,ByteArray>):String?
}
internal interface MiniAnnotationReceiptStore:MiniAnnotationSyncStore {
    fun compareAndSetAccepted(accountId:String,revision:String,command:MiniAnnotationNext.Append,ackId:String):String?
}
internal fun interface MiniAnnotationSender {
    fun send(credential:MiniAnnotationCredential,command:MiniAnnotationNext,
        bytes:ByteArray?,stillCurrent:()->Boolean):MiniAnnotationReply
}

internal class MiniAnnotationSync(
    private val sessions:MiniAnnotationSessionProvider,
    private val store:MiniAnnotationSyncStore,
    private val sender:MiniAnnotationSender,
    private val enabled:()->Boolean
) {
    companion object {
        // Both periodic and immediate workers (and all engine instances)
        // share this lock. WorkManager unique names alone are not sufficient.
        private val flight=ReentrantLock()
        private const val MAX_STEPS=4
    }
    fun drain(stopped:()->Boolean):MiniAnnotationSyncResult {
        if(!enabled())return MiniAnnotationSyncResult.INACTIVE
        if(stopped()||!flight.tryLock())return MiniAnnotationSyncResult.RETRY
        try{
            repeat(MAX_STEPS){
                if(!enabled())return MiniAnnotationSyncResult.INACTIVE
                if(stopped())return MiniAnnotationSyncResult.RETRY
                val result=sessions.withLease{session->step(session,stopped)}
                if(result!=MiniAnnotationSyncResult.PROGRESSED)return result
            }
            // Yield after bounded work. The next invocation re-reads durable state.
            return MiniAnnotationSyncResult.RETRY
        }catch(_:Exception){
            // Do not continue sending after an uncertain storage/lease failure.
            return MiniAnnotationSyncResult.LOCAL_FAILURE
        }finally{flight.unlock()}
    }
    private fun step(session:MiniAnnotationSession,stopped:()->Boolean):MiniAnnotationSyncResult{
        val credential=session.credential
        fun current()=enabled()&&!stopped()&&session.stillCurrent()
        if(!MiniAnnotationTransportPolicy.validCredential(credential))return MiniAnnotationSyncResult.INACTIVE
        if(!current())return MiniAnnotationSyncResult.RETRY
        val snapshot=store.read(credential.accountId)
        try{
            if(snapshot.accountId!=credential.accountId||!MiniAnnotationVaultCodec.valid(snapshot))
                return MiniAnnotationSyncResult.LOCAL_FAILURE
            val ack=session.acknowledgedReports().toSet()
            val command=MiniAnnotationQueue.next(snapshot.queue,credential.accountId,ack)
            when(command){
                MiniAnnotationNext.Idle->return MiniAnnotationSyncResult.IDLE
                MiniAnnotationNext.WaitForReport->return MiniAnnotationSyncResult.WAIT_REPORT
                is MiniAnnotationNext.Blocked->return MiniAnnotationSyncResult.BLOCKED
                MiniAnnotationNext.WrongAccount,MiniAnnotationNext.InvalidQueue->return MiniAnnotationSyncResult.LOCAL_FAILURE
                else->Unit
            }
            if(!current())return MiniAnnotationSyncResult.RETRY
            if(command is MiniAnnotationNext.Append&&store !is MiniAnnotationReceiptStore)
                return MiniAnnotationSyncResult.LOCAL_FAILURE
            val bytes=(command as? MiniAnnotationNext.Upload)?.let{snapshot.photos[it.photo.id]}
            val reply=sender.send(credential,command,bytes,::current)
            // Cancellation or lease change after a request may leave a committed
            // server operation. Keep local IDs unchanged for exact replay.
            if(!current()||reply==MiniAnnotationReply.Retry)return MiniAnnotationSyncResult.RETRY
            val latestAck=session.acknowledgedReports().toSet()
            if(MiniAnnotationQueue.next(snapshot.queue,credential.accountId,latestAck)!=command)
                return MiniAnnotationSyncResult.RETRY
            val transition=MiniAnnotationQueue.apply(snapshot.queue,credential.accountId,latestAck,command,reply)
            if(!transition.changed)return MiniAnnotationSyncResult.LOCAL_FAILURE
            val remaining=transition.state.entries.flatMap{it.draft.photos}.map{it.id}.toSet()
            val retained=snapshot.photos.filterKeys{it in remaining}
            if(!current())return MiniAnnotationSyncResult.RETRY
            val saved=(if(command is MiniAnnotationNext.Append&&reply is MiniAnnotationReply.Accepted){
                val receiptStore=store as? MiniAnnotationReceiptStore?:return MiniAnnotationSyncResult.LOCAL_FAILURE
                receiptStore.compareAndSetAccepted(credential.accountId,snapshot.revision,command,reply.id)
            }else store.compareAndSet(credential.accountId,snapshot.revision,transition.state,retained))
                ?:return MiniAnnotationSyncResult.RETRY
            if(!MiniAnnotationTransportPolicy.uuid(saved)||saved==snapshot.revision)
                return MiniAnnotationSyncResult.LOCAL_FAILURE
            return if(reply is MiniAnnotationReply.Rejected)MiniAnnotationSyncResult.BLOCKED
                else MiniAnnotationSyncResult.PROGRESSED
        }finally{MiniAnnotationVaultCodec.clear(snapshot)}
    }
}
