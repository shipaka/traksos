package ru.traksos.minidiagnostic

import java.security.MessageDigest

internal enum class MiniLocalCode {
    READY, NOT_ENROLLED, ENROLLED, QUEUED, ALREADY_QUEUED, RESUMED, NOTHING_TO_RESUME,
    INACTIVE, BUSY, WRONG_REPORT, INVALID, CONFLICT, CAPACITY, STORAGE_FAILURE,
    DRAFT_SAVED, DRAFT_DISCARDED, NO_DRAFT, SERVER_ACKNOWLEDGED, HISTORY_RECONCILED, HISTORY_UNAVAILABLE
}
internal data class MiniLocalRow(val operationId:String,val photoCount:Int,val uploadedCount:Int,
    val blocked:MiniAnnotationBlock?,val reportAcknowledged:Boolean,val firstInQueue:Boolean)
internal data class MiniLocalResult(val code:MiniLocalCode,val rows:List<MiniLocalRow> = emptyList(),
    val totalPending:Int=0,val observed:Boolean=false,val savedDraft:MiniAnnotationDraft?=null,
    val anotherDraftExists:Boolean=false,
    val confirmed:List<MiniAnnotationReceipt> = emptyList(),val receiptHistoryIncomplete:Boolean=true,val reconciliation:MiniReconcileSummary?=null)
internal class MiniLocalPhoto(val id:String,val mediaType:String,val bytes:ByteArray)
internal interface MiniLocalSession {
    val accountId:String
    fun stillCurrent():Boolean
    fun knowsReport(reportId:String):Boolean
    fun reportAcknowledged(reportId:String):Boolean
    fun historyCredential():MiniAnnotationCredential?=null
}
internal fun interface MiniLocalSessionProvider {
    fun withLease(action:(MiniLocalSession)->MiniLocalResult):MiniLocalResult
}
internal interface MiniLocalStore:MiniAnnotationSyncStore {
    fun exists():Boolean
    fun enroll(accountId:String):Boolean
}

// Local-only operations. The exact account/report must be established by the
// existing private-history lifecycle, not by an arbitrary UI report identifier.
// Only explicit reconciliation reads the server through an injected reader; no scheduling.
internal class MiniAnnotationLocalCapture(
    private val sessions:MiniLocalSessionProvider,private val store:MiniLocalStore,
    private val historyReader:MiniHistoryReader?=null,private val enabled:()->Boolean
){
    private fun run(account:String,report:String,action:(MiniLocalSession)->MiniLocalResult):MiniLocalResult {
        if(!enabled())return MiniLocalResult(MiniLocalCode.INACTIVE)
        if(!MiniAnnotationTransportPolicy.uuid(account)||!MiniAnnotationTransportPolicy.uuid(report))
            return MiniLocalResult(MiniLocalCode.INVALID)
        return try{
            sessions.withLease{session->
                if(!enabled()||session.accountId!=account||!session.stillCurrent())
                    MiniLocalResult(MiniLocalCode.INACTIVE)
                else if(!session.knowsReport(report))MiniLocalResult(MiniLocalCode.WRONG_REPORT)
                else action(session)
            }
        }catch(_:Exception){MiniLocalResult(MiniLocalCode.STORAGE_FAILURE)}
    }
    private fun current(s:MiniLocalSession,report:String)=enabled()&&s.stillCurrent()&&s.knowsReport(report)
    private fun snapshot(s:MiniLocalSession,block:(MiniAnnotationVaultSnapshot)->MiniLocalResult):MiniLocalResult {
        if(!store.exists())return MiniLocalResult(MiniLocalCode.NOT_ENROLLED)
        val snap=store.read(s.accountId)
        try{
            check(snap.accountId==s.accountId&&MiniAnnotationVaultCodec.valid(snap))
            return block(snap)
        }finally{MiniAnnotationVaultCodec.clear(snap)}
    }
    private fun view(s:MiniLocalSession,report:String,queue:MiniAnnotationQueueState,code:MiniLocalCode,draft:MiniAnnotationDraft?=null,
        receipts:MiniAnnotationReceiptHistory=MiniAnnotationReceiptHistory()):MiniLocalResult{
        if(!current(s,report))return MiniLocalResult(MiniLocalCode.INACTIVE)
        val ack=s.reportAcknowledged(report)
        val rows=queue.entries.mapIndexedNotNull{i,e->
            if(e.draft.reportId!=report)null else MiniLocalRow(e.draft.operationId,e.draft.photos.size,
                e.uploaded.size,e.blocked,ack,i==0)
        }
        // No comment, photo bytes, foreign report IDs or claim of server acceptance.
        return MiniLocalResult(code,rows,queue.entries.size,observed=true,
            savedDraft=draft?.takeIf{it.reportId==report},anotherDraftExists=draft!=null&&draft.reportId!=report,
            confirmed=receipts.items.filter{it.reportId==report},receiptHistoryIncomplete=receipts.incomplete)
    }
    fun status(account:String,report:String)=run(account,report){s->
        snapshot(s){view(s,report,it.queue,MiniLocalCode.READY,it.savedDraft,it.receipts)}
    }
    fun enroll(account:String,report:String)=run(account,report){s->
        if(store.exists())snapshot(s){view(s,report,it.queue,MiniLocalCode.READY,it.savedDraft,it.receipts)}
        else if(!current(s,report))MiniLocalResult(MiniLocalCode.INACTIVE)
        else if(!store.enroll(account))MiniLocalResult(MiniLocalCode.STORAGE_FAILURE)
        else snapshot(s){view(s,report,it.queue,MiniLocalCode.ENROLLED,it.savedDraft,it.receipts)}
    }
    fun enqueue(account:String,report:String,operation:String,observedAt:Long,comment:String?,
        photos:List<MiniLocalPhoto>)=run(account,report){s->
        if(photos.size>5||photos.any{it.bytes.size !in 1000..MiniAnnotationQueue.MAX_PHOTO_BYTES}||
            photos.map{it.id}.distinct().size!=photos.size)return@run MiniLocalResult(MiniLocalCode.INVALID)
        val copied=photos.associate{it.id to it.bytes.copyOf()}
        try{
            val refs=photos.map{p->
                val b=copied.getValue(p.id)
                val sha=MessageDigest.getInstance("SHA-256").digest(b)
                    .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
                MiniAnnotationPhoto(p.id,p.mediaType,b.size,sha)
            }
            val draft=MiniAnnotationDraft(account,report,operation,observedAt,comment?.trim()?.takeIf{it.isNotEmpty()},refs)
            snapshot(s){old->
                if(old.savedDraft!=null||old.receipts.items.any{it.operationId==operation})
                    return@snapshot view(s,report,old.queue,MiniLocalCode.CONFLICT,old.savedDraft,old.receipts)
                val added=MiniAnnotationQueue.add(old.queue,account,draft)
                val code=when(added.result){
                    MiniAnnotationAdd.ADDED->MiniLocalCode.QUEUED
                    MiniAnnotationAdd.ALREADY_QUEUED->MiniLocalCode.ALREADY_QUEUED
                    MiniAnnotationAdd.CONFLICT->MiniLocalCode.CONFLICT
                    MiniAnnotationAdd.CAPACITY->MiniLocalCode.CAPACITY
                    MiniAnnotationAdd.INVALID->MiniLocalCode.INVALID
                    MiniAnnotationAdd.WRONG_ACCOUNT->MiniLocalCode.INACTIVE
                }
                if(added.result!=MiniAnnotationAdd.ADDED)return@snapshot view(s,report,old.queue,code,old.savedDraft,old.receipts)
                if(!current(s,report))return@snapshot MiniLocalResult(MiniLocalCode.INACTIVE)
                val all=old.photos+copied
                val revision=store.compareAndSet(account,old.revision,added.state,all)
                    ?:return@snapshot MiniLocalResult(MiniLocalCode.BUSY)
                check(MiniAnnotationTransportPolicy.uuid(revision)&&revision!=old.revision)
                view(s,report,added.state,code,old.savedDraft,old.receipts)
            }
        }finally{copied.values.forEach{it.fill(0)}}
    }
    fun resume(account:String,report:String,operation:String)=run(account,report){s->
        snapshot(s){old->
            val first=old.queue.entries.firstOrNull()
            if(first==null||first.draft.reportId!=report||first.draft.operationId!=operation)
                return@snapshot view(s,report,old.queue,MiniLocalCode.NOTHING_TO_RESUME,old.savedDraft,old.receipts)
            val transition=MiniAnnotationQueue.resume(old.queue,account,operation)
            if(!transition.changed)return@snapshot view(s,report,old.queue,MiniLocalCode.NOTHING_TO_RESUME,old.savedDraft,old.receipts)
            if(!current(s,report))return@snapshot MiniLocalResult(MiniLocalCode.INACTIVE)
            val revision=store.compareAndSet(account,old.revision,transition.state,old.photos)
                ?:return@snapshot MiniLocalResult(MiniLocalCode.BUSY)
            check(MiniAnnotationTransportPolicy.uuid(revision)&&revision!=old.revision)
            view(s,report,transition.state,MiniLocalCode.RESUMED,old.savedDraft,old.receipts)
        }
    }

    private fun draftChange(account:String,report:String,
        action:(MiniAnnotationVaultSnapshot)->MiniDraftTransition)=run(account,report){s->
        val draftStore=store as? MiniDraftStore ?: return@run MiniLocalResult(MiniLocalCode.INACTIVE)
        snapshot(s){old->
            val change=action(old)
            val next=change.snapshot
            if(next==null)return@snapshot view(s,report,old.queue,change.code,old.savedDraft,old.receipts)
            if(!current(s,report))return@snapshot MiniLocalResult(MiniLocalCode.INACTIVE)
            val revision=draftStore.compareAndSetDraft(account,old.revision,next.queue,next.photos,next.savedDraft)
                ?:return@snapshot MiniLocalResult(MiniLocalCode.BUSY)
            check(MiniAnnotationTransportPolicy.uuid(revision)&&revision!=old.revision)
            view(s,report,next.queue,change.code,next.savedDraft,next.receipts)
        }
    }
    fun reconcile(account:String,report:String)=run(account,report){s->
        val historyStore=store as? MiniHistoryReceiptStore?:return@run MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
        val reader=historyReader?:return@run MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
        val credential=s.historyCredential()?.takeIf{it.accountId==account}?:return@run MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
        snapshot(s){old->
            val history=reader.read(credential,report){current(s,report)}
                ?:return@snapshot MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
            if(!current(s,report)||history.reportId!=report)return@snapshot MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
            val plan=MiniAnnotationHistoryReconcile.plan(old,history)?:return@snapshot MiniLocalResult(MiniLocalCode.HISTORY_UNAVAILABLE)
            if(plan.summary.conflicting>0)return@snapshot view(s,report,old.queue,MiniLocalCode.CONFLICT,old.savedDraft,old.receipts).copy(reconciliation=plan.summary)
            if(plan.receipts!=old.receipts){
                if(!current(s,report))return@snapshot MiniLocalResult(MiniLocalCode.INACTIVE)
                val revision=historyStore.compareAndSetHistory(account,old.revision,history)?:return@snapshot MiniLocalResult(MiniLocalCode.BUSY)
                check(MiniAnnotationTransportPolicy.uuid(revision)&&revision!=old.revision)
            }
            view(s,report,old.queue,MiniLocalCode.HISTORY_RECONCILED,old.savedDraft,plan.receipts).let{
                if(it.observed)it.copy(reconciliation=plan.summary) else it
            }
        }
    }
    fun saveDraft(account:String,report:String,operation:String,observedAt:Long,comment:String?,
        photos:List<MiniLocalPhoto>)=draftChange(account,report){old->
        MiniAnnotationDraftRecovery.save(old,report,operation,observedAt,comment,photos)
    }
    fun promoteDraft(account:String,report:String,operation:String)=draftChange(account,report){old->
        MiniAnnotationDraftRecovery.promote(old,report,operation)
    }
    fun discardDraft(account:String,report:String,operation:String)=draftChange(account,report){old->
        MiniAnnotationDraftRecovery.discard(old,report,operation)
    }
}
