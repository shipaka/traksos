package ru.traksos.minidiagnostic

// Existing server GET history is current-authority filtered, never a full
// account export. Do not infer rejection or deletion from a missing row.
internal data class MiniServerPhoto(val photoId:String,val status:String)
internal data class MiniServerAnnotation(val operationId:String,val observedAt:Long,val acceptedAt:Long,
    val comment:String?,val photos:List<MiniServerPhoto>)
internal data class MiniServerAnnotationHistory(val reportId:String,val items:List<MiniServerAnnotation>)
internal data class MiniReconcileSummary(val serverCount:Int,val imported:Int,val matchedPending:Int,
    val conflicting:Int,val notObservedPending:Int)
internal data class MiniReconcilePlan(val receipts:MiniAnnotationReceiptHistory,val summary:MiniReconcileSummary)
internal fun interface MiniHistoryReader {
    fun read(credential:MiniAnnotationCredential,reportId:String,stillCurrent:()->Boolean):MiniServerAnnotationHistory?
}
internal interface MiniHistoryReceiptStore:MiniLocalStore{
    fun compareAndSetHistory(accountId:String,revision:String,history:MiniServerAnnotationHistory):String?
}
internal object MiniAnnotationHistoryReconcile{
    const val MAX_ITEMS=500
    fun valid(h:MiniServerAnnotationHistory):Boolean{
        if(!MiniAnnotationTransportPolicy.uuid(h.reportId)||h.items.size>MAX_ITEMS||
            h.items.map{it.operationId}.distinct().size!=h.items.size)return false
        if(h.items.flatMap{it.photos}.map{it.photoId}.distinct().size>12)return false
        var prior:MiniServerAnnotation?=null
        for(e in h.items){
            if(!MiniAnnotationTransportPolicy.uuid(e.operationId)||
                e.observedAt !in 0L..8_640_000_000_000_000L||e.acceptedAt !in e.observedAt..8_640_000_000_000_000L||
                (e.comment==null&&e.photos.isEmpty())||
                e.comment?.let{it.length !in 1..2000||it.trim()!=it||it.any{ch->ch.code in 0..8||ch.code in 11..12||ch.code in 14..31||ch.code==127}}==true||
                e.photos.size>5||e.photos.map{it.photoId}.distinct().size!=e.photos.size||
                e.photos.any{!MiniAnnotationTransportPolicy.uuid(it.photoId)||it.status !in setOf("recorded","revoked","unavailable")})return false
            val previous=prior
            if(previous!=null&&(previous.acceptedAt>e.acceptedAt||
                (previous.acceptedAt==e.acceptedAt&&previous.operationId>=e.operationId)))return false
            prior=e
        }
        return true
    }
    private fun matches(d:MiniAnnotationDraft,e:MiniServerAnnotation)=
        d.observedAt==e.observedAt&&d.comment==e.comment&&d.photos.map{it.id}==e.photos.map{it.photoId}
    fun plan(old:MiniAnnotationVaultSnapshot,h:MiniServerAnnotationHistory):MiniReconcilePlan?{
        if(!MiniAnnotationVaultCodec.valid(old)||!valid(h))return null
        val known=old.receipts.items.associateBy{it.operationId}
        val pending=old.queue.entries.associateBy{it.draft.operationId}
        val draft=old.savedDraft
        val added=mutableListOf<MiniAnnotationReceipt>()
        var matched=0;var conflicts=0
        for(e in h.items){
            val existing=known[e.operationId];val queued=pending[e.operationId]?.draft
            when{
                existing!=null->if(existing.reportId!=h.reportId||existing.photoCount!=e.photos.size)conflicts++
                queued!=null->if(queued.reportId==h.reportId&&matches(queued,e))matched++ else conflicts++
                draft?.operationId==e.operationId->conflicts++ // unsent draft is never promoted by a read
                else->added.add(MiniAnnotationReceipt(h.reportId,e.operationId,e.photos.size))
            }
        }
        // A contradictory response is not a trusted import, even for its other rows.
        val imported=if(conflicts==0)added else emptyList()
        val all=old.receipts.items+imported
        val history=MiniAnnotationReceiptHistory(all.takeLast(MiniAnnotationReceiptLedger.MAX),
            old.receipts.incomplete||all.size>MiniAnnotationReceiptLedger.MAX)
        val seen=h.items.map{it.operationId}.toSet()
        val absent=pending.values.count{it.draft.reportId==h.reportId&&it.draft.operationId !in seen}
        return MiniReconcilePlan(history,MiniReconcileSummary(h.items.size,imported.size,matched,conflicts,absent))
    }
}
