package ru.traksos.minidiagnostic

import java.security.MessageDigest

internal interface MiniDraftStore:MiniLocalStore{
    fun compareAndSetDraft(accountId:String,revision:String,queue:MiniAnnotationQueueState,
        photos:Map<String,ByteArray>,draft:MiniAnnotationDraft?):String?
}
internal data class MiniDraftTransition(val code:MiniLocalCode,val snapshot:MiniAnnotationVaultSnapshot?=null)
internal object MiniAnnotationDraftRecovery{
    fun save(old:MiniAnnotationVaultSnapshot,report:String,operation:String,observedAt:Long,
        comment:String?,photos:List<MiniLocalPhoto>):MiniDraftTransition{
        fun result(code:MiniLocalCode)=MiniDraftTransition(code)
        if(!MiniAnnotationVaultCodec.valid(old)||photos.size>5||
            photos.map{it.id}.distinct().size!=photos.size||
            photos.any{it.bytes.size !in 1000..MiniAnnotationQueue.MAX_PHOTO_BYTES})
            return result(MiniLocalCode.INVALID)
        val refs=photos.map{p->
            val sha=MessageDigest.getInstance("SHA-256").digest(p.bytes)
                .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
            MiniAnnotationPhoto(p.id,p.mediaType,p.bytes.size,sha)
        }
        val draft=MiniAnnotationDraft(old.accountId,report,operation,observedAt,
            comment?.trim()?.takeIf{it.isNotEmpty()},refs)
        if(!MiniAnnotationQueue.validState(MiniAnnotationQueueState(listOf(MiniAnnotationPending(draft)))))
            return result(MiniLocalCode.INVALID)
        old.savedDraft?.let{existing->
            return result(if(existing==draft&&photos.all{old.photos[it.id]?.contentEquals(it.bytes)==true})
                MiniLocalCode.DRAFT_SAVED else MiniLocalCode.CONFLICT)
        }
        if(old.receipts.items.any{it.operationId==operation}||old.queue.entries.any{it.draft.operationId==operation}||photos.any{it.id in old.photos})
            return result(MiniLocalCode.CONFLICT)
        val next=old.copy(photos=old.photos+photos.associate{it.id to it.bytes},savedDraft=draft)
        if(!MiniAnnotationVaultCodec.valid(next))return result(MiniLocalCode.CAPACITY)
        return MiniDraftTransition(MiniLocalCode.DRAFT_SAVED,next)
    }
    fun promote(old:MiniAnnotationVaultSnapshot,report:String,operation:String):MiniDraftTransition{
        if(!MiniAnnotationVaultCodec.valid(old))return MiniDraftTransition(MiniLocalCode.INVALID)
        val draft=old.savedDraft?:return MiniDraftTransition(when{
            old.receipts.items.any{it.operationId==operation&&it.reportId==report}->MiniLocalCode.SERVER_ACKNOWLEDGED
            old.queue.entries.any{it.draft.operationId==operation&&it.draft.reportId==report}->MiniLocalCode.ALREADY_QUEUED
            old.receipts.items.any{it.operationId==operation}||old.queue.entries.any{it.draft.operationId==operation}->MiniLocalCode.CONFLICT
            else->MiniLocalCode.NO_DRAFT
        })
        if(draft.reportId!=report||draft.operationId!=operation)return MiniDraftTransition(MiniLocalCode.CONFLICT)
        val added=MiniAnnotationQueue.add(old.queue,old.accountId,draft)
        if(added.result!=MiniAnnotationAdd.ADDED)return MiniDraftTransition(MiniLocalCode.CONFLICT)
        val next=old.copy(queue=added.state,savedDraft=null)
        check(MiniAnnotationVaultCodec.valid(next))
        return MiniDraftTransition(MiniLocalCode.QUEUED,next)
    }
    fun discard(old:MiniAnnotationVaultSnapshot,report:String,operation:String):MiniDraftTransition{
        if(!MiniAnnotationVaultCodec.valid(old))return MiniDraftTransition(MiniLocalCode.INVALID)
        val draft=old.savedDraft?:return MiniDraftTransition(MiniLocalCode.NO_DRAFT)
        if(draft.reportId!=report||draft.operationId!=operation)return MiniDraftTransition(MiniLocalCode.CONFLICT)
        val ids=draft.photos.map{it.id}.toSet()
        val next=old.copy(savedDraft=null,photos=old.photos.filterKeys{it !in ids})
        check(MiniAnnotationVaultCodec.valid(next))
        return MiniDraftTransition(MiniLocalCode.DRAFT_DISCARDED,next)
    }
}
