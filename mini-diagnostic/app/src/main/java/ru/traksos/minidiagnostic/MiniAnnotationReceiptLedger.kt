package ru.traksos.minidiagnostic

// Local evidence of the final append ACK only; never inferred from photo
// upload, queue disappearance, a timestamp, or the original report ACK.
internal data class MiniAnnotationReceipt(val reportId:String,val operationId:String,val photoCount:Int)
internal data class MiniAnnotationReceiptHistory(val items:List<MiniAnnotationReceipt> = emptyList(),
    val incomplete:Boolean=true)
internal object MiniAnnotationReceiptLedger{
    const val MAX=1024
    fun valid(h:MiniAnnotationReceiptHistory):Boolean =
        h.items.size<=MAX&&h.items.map{it.operationId}.distinct().size==h.items.size&&
            h.items.all{MiniAnnotationTransportPolicy.uuid(it.reportId)&&
                MiniAnnotationTransportPolicy.uuid(it.operationId)&&it.photoCount in 0..5}
    // Called with the exact current snapshot under revision CAS. It derives
    // both removal and receipt from the acknowledged head, not caller counts.
    fun accept(old:MiniAnnotationVaultSnapshot,command:MiniAnnotationNext.Append,ackId:String):MiniAnnotationVaultSnapshot?{
        if(!MiniAnnotationVaultCodec.valid(old)||ackId!=command.draft.operationId)return null
        val head=old.queue.entries.firstOrNull()?:return null
        if(head.draft!=command.draft||head.blocked!=null||
            head.uploaded!=head.draft.photos.map{it.id}.toSet()||
            old.receipts.items.any{it.operationId==ackId})return null
        val receipt=MiniAnnotationReceipt(head.draft.reportId,ackId,head.draft.photos.size)
        val all=old.receipts.items+receipt
        val history=MiniAnnotationReceiptHistory(all.takeLast(MAX),old.receipts.incomplete||all.size>MAX)
        val ids=head.draft.photos.map{it.id}.toSet()
        val next=old.copy(queue=MiniAnnotationQueueState(old.queue.entries.drop(1)),
            photos=old.photos.filterKeys{it !in ids},receipts=history)
        return next.takeIf{MiniAnnotationVaultCodec.valid(it)}
    }
}
