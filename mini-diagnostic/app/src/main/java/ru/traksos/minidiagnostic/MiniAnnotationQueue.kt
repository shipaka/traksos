package ru.traksos.minidiagnostic

import java.util.UUID

// Pure queue transitions. The persistence layer must store each new snapshot
// atomically, encrypted, before starting another network operation.
data class MiniAnnotationPhoto(val id:String,val mediaType:String,val sizeBytes:Int,val sha256:String)
data class MiniAnnotationDraft(
    val accountId:String,val reportId:String,val operationId:String,
    val observedAt:Long,val comment:String?,val photos:List<MiniAnnotationPhoto>
)
enum class MiniAnnotationBlock { ACCESS, CONFLICT, CAPACITY, INVALID, LOCAL_FILE, UNEXPECTED }
data class MiniAnnotationPending(
    val draft:MiniAnnotationDraft,
    val uploaded:Set<String> = emptySet(),
    val blocked:MiniAnnotationBlock? = null
)
data class MiniAnnotationQueueState(val entries:List<MiniAnnotationPending> = emptyList())
enum class MiniAnnotationAdd { ADDED, ALREADY_QUEUED, INVALID, CONFLICT, CAPACITY, WRONG_ACCOUNT }
data class MiniAnnotationAddResult(val state:MiniAnnotationQueueState,val result:MiniAnnotationAdd)
sealed interface MiniAnnotationNext {
    data object Idle:MiniAnnotationNext
    data object WrongAccount:MiniAnnotationNext
    data object InvalidQueue:MiniAnnotationNext
    data object WaitForReport:MiniAnnotationNext
    data class Blocked(val reason:MiniAnnotationBlock):MiniAnnotationNext
    data class Upload(val accountId:String,val reportId:String,val operationId:String,
        val photo:MiniAnnotationPhoto):MiniAnnotationNext
    data class Append(val draft:MiniAnnotationDraft):MiniAnnotationNext
}
sealed interface MiniAnnotationReply {
    data class Accepted(val id:String):MiniAnnotationReply
    data object Retry:MiniAnnotationReply
    data class Rejected(val reason:MiniAnnotationBlock):MiniAnnotationReply
}
data class MiniAnnotationTransition(val state:MiniAnnotationQueueState,val changed:Boolean)

object MiniAnnotationQueue {
    const val MAX_ENTRIES=50
    const val MAX_PHOTO_BYTES=600_000
    const val MAX_TOTAL_BYTES=20_000_000L
    private val hash=Regex("[0-9a-f]{64}")
    private val mime=setOf("image/jpeg","image/png","image/webp")
    private fun uuid(s:String)=runCatching{UUID.fromString(s).toString()==s}.getOrDefault(false)
    private fun valid(d:MiniAnnotationDraft):Boolean =
        uuid(d.accountId)&&uuid(d.reportId)&&uuid(d.operationId)&&
        d.observedAt in 0L..8_640_000_000_000_000L&&
        (d.comment!=null||d.photos.isNotEmpty())&&
        (d.comment==null||(d.comment.length in 1..2000&&d.comment.trim()==d.comment&&
            d.comment.none{it.code in 0..8||it.code in 11..12||it.code in 14..31||it.code==127}))&&
        d.photos.size<=5&&d.photos.map{it.id}.toSet().size==d.photos.size&&
        d.photos.all{uuid(it.id)&&it.mediaType in mime&&it.sizeBytes in 1000..MAX_PHOTO_BYTES&&hash.matches(it.sha256)}
    private fun snapshot(d:MiniAnnotationDraft)=d.copy(photos=d.photos.toList())
    fun validState(s:MiniAnnotationQueueState):Boolean {
        if(s.entries.size>MAX_ENTRIES)return false
        if(s.entries.map{it.draft.accountId}.distinct().size>1)return false
        if(s.entries.map{it.draft.operationId}.distinct().size!=s.entries.size)return false
        // Every photo is owned by exactly one queued operation. Never reuse
        // a photo ID for a different payload or silently migrate accounts.
        val photos=s.entries.flatMap{it.draft.photos}
        if(photos.map{it.id}.distinct().size!=photos.size)return false
        if(photos.sumOf{it.sizeBytes.toLong()}>MAX_TOTAL_BYTES)return false
        return s.entries.all{valid(it.draft)&&it.uploaded.all{p->it.draft.photos.any{photo->photo.id==p}}}
    }
    fun canSwitchAccount(s:MiniAnnotationQueueState)=validState(s)&&s.entries.isEmpty()
    fun add(s:MiniAnnotationQueueState,activeAccount:String,draft:MiniAnnotationDraft):MiniAnnotationAddResult {
        fun result(v:MiniAnnotationAdd)=MiniAnnotationAddResult(s,v)
        if(!validState(s)||!valid(draft)||!uuid(activeAccount))return result(MiniAnnotationAdd.INVALID)
        if(draft.accountId!=activeAccount||s.entries.any{it.draft.accountId!=activeAccount})
            return result(MiniAnnotationAdd.WRONG_ACCOUNT)
        val old=s.entries.find{it.draft.operationId==draft.operationId}
        if(old!=null)return result(if(old.draft==draft)MiniAnnotationAdd.ALREADY_QUEUED else MiniAnnotationAdd.CONFLICT)
        val existing=s.entries.flatMap{it.draft.photos}.map{it.id}.toSet()
        if(draft.photos.any{it.id in existing})return result(MiniAnnotationAdd.CONFLICT)
        val next=MiniAnnotationQueueState(s.entries+MiniAnnotationPending(snapshot(draft)))
        if(!validState(next))return result(MiniAnnotationAdd.CAPACITY)
        return MiniAnnotationAddResult(next,MiniAnnotationAdd.ADDED)
    }
    // acknowledgedReports must be provided by the existing private-report
    // synchronization layer, bound to activeAccount. Absence of an outbox
    // item alone is NOT evidence that the server accepted the report.
    fun next(s:MiniAnnotationQueueState,activeAccount:String,acknowledgedReports:Set<String>):MiniAnnotationNext {
        if(!validState(s)||!uuid(activeAccount))return MiniAnnotationNext.InvalidQueue
        val e=s.entries.firstOrNull()?:return MiniAnnotationNext.Idle
        if(e.draft.accountId!=activeAccount)return MiniAnnotationNext.WrongAccount
        e.blocked?.let{return MiniAnnotationNext.Blocked(it)}
        if(e.draft.reportId !in acknowledgedReports)return MiniAnnotationNext.WaitForReport
        val photo=e.draft.photos.firstOrNull{it.id !in e.uploaded}
        return if(photo!=null)MiniAnnotationNext.Upload(activeAccount,e.draft.reportId,e.draft.operationId,photo)
            else MiniAnnotationNext.Append(snapshot(e.draft))
    }
    // Apply only a response to the exact currently selected command under
    // the same account. A late reply cannot mutate a new queue head.
    fun apply(s:MiniAnnotationQueueState,activeAccount:String,acknowledgedReports:Set<String>,
        command:MiniAnnotationNext,reply:MiniAnnotationReply):MiniAnnotationTransition {
        fun unchanged()=MiniAnnotationTransition(s,false)
        if(next(s,activeAccount,acknowledgedReports)!=command)return unchanged()
        if(command !is MiniAnnotationNext.Upload&&command !is MiniAnnotationNext.Append)return unchanged()
        val e=s.entries.first()
        val replacement=when(reply){
            MiniAnnotationReply.Retry->return unchanged()
            is MiniAnnotationReply.Rejected->e.copy(blocked=reply.reason)
            is MiniAnnotationReply.Accepted->{
                when(command){
                    is MiniAnnotationNext.Upload->{
                        if(reply.id!=command.photo.id)return unchanged()
                        e.copy(uploaded=e.uploaded+reply.id)
                    }
                    is MiniAnnotationNext.Append->{
                        if(reply.id!=command.draft.operationId)return unchanged()
                        return MiniAnnotationTransition(MiniAnnotationQueueState(s.entries.drop(1)),true)
                    }
                    else->return unchanged()
                }
            }
        }
        return MiniAnnotationTransition(MiniAnnotationQueueState(listOf(replacement)+s.entries.drop(1)),true)
    }
    // Explicit user action only; the same operation/photo IDs and bytes remain.
    // No automatic unblocking on permanent errors or account switch.
    fun resume(s:MiniAnnotationQueueState,activeAccount:String,operationId:String):MiniAnnotationTransition {
        if(!validState(s))return MiniAnnotationTransition(s,false)
        val e=s.entries.firstOrNull()?:return MiniAnnotationTransition(s,false)
        if(e.draft.accountId!=activeAccount||e.draft.operationId!=operationId||e.blocked==null)
            return MiniAnnotationTransition(s,false)
        return MiniAnnotationTransition(MiniAnnotationQueueState(listOf(e.copy(blocked=null))+s.entries.drop(1)),true)
    }
}
