package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationQueueTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1)
    private val report=id(2)
    private val ack=setOf(report)
    private val photo=MiniAnnotationPhoto(id(4),"image/png",1200,"a".repeat(64))
    private fun draft(n:Int=3,photos:List<MiniAnnotationPhoto> = listOf(photo))=
        MiniAnnotationDraft(account,report,id(n),100,"note",photos)
    private fun queued(d:MiniAnnotationDraft=draft())=
        MiniAnnotationQueue.add(MiniAnnotationQueueState(),account,d).state
    @Test fun exactDuplicateDoesNotRewriteQueue(){
        val s=queued()
        assertEquals(MiniAnnotationAdd.ALREADY_QUEUED,MiniAnnotationQueue.add(s,account,draft()).result)
        assertEquals(MiniAnnotationAdd.CONFLICT,MiniAnnotationQueue.add(s,account,draft().copy(comment="changed")).result)
        assertEquals("note",s.entries.first().draft.comment)
    }
    @Test fun photoUploadThenAppendOnlyAfterReportAck(){
        val s=queued()
        assertEquals(MiniAnnotationNext.WaitForReport,MiniAnnotationQueue.next(s,account,emptySet()))
        val upload=MiniAnnotationQueue.next(s,account,ack)
        assertTrue(upload is MiniAnnotationNext.Upload)
        val uploaded=MiniAnnotationQueue.apply(s,account,ack,upload,MiniAnnotationReply.Accepted(photo.id))
        assertTrue(uploaded.changed)
        val append=MiniAnnotationQueue.next(uploaded.state,account,ack)
        assertEquals(MiniAnnotationNext.Append(draft()),append)
        val completed=MiniAnnotationQueue.apply(uploaded.state,account,ack,append,MiniAnnotationReply.Accepted(id(3)))
        assertTrue(completed.changed)
        assertTrue(completed.state.entries.isEmpty())
    }
    @Test fun retriesKeepExactIdsAndWrongAckCannotAdvance(){
        val s=queued();val cmd=MiniAnnotationQueue.next(s,account,ack)
        assertEquals(s,MiniAnnotationQueue.apply(s,account,ack,cmd,MiniAnnotationReply.Retry).state)
        assertFalse(MiniAnnotationQueue.apply(s,account,ack,cmd,MiniAnnotationReply.Accepted(id(99))).changed)
        assertEquals(cmd,MiniAnnotationQueue.next(s,account,ack))
    }
    @Test fun lateAckAndAccountSwitchCannotMutateQueue(){
        val s=queued();val cmd=MiniAnnotationQueue.next(s,account,ack)
        assertEquals(MiniAnnotationNext.WrongAccount,MiniAnnotationQueue.next(s,id(9),ack))
        assertFalse(MiniAnnotationQueue.canSwitchAccount(s))
        assertFalse(MiniAnnotationQueue.apply(s,id(9),ack,cmd,MiniAnnotationReply.Accepted(photo.id)).changed)
        val advanced=MiniAnnotationQueue.apply(s,account,ack,cmd,MiniAnnotationReply.Accepted(photo.id)).state
        assertFalse(MiniAnnotationQueue.apply(advanced,account,ack,cmd,MiniAnnotationReply.Accepted(photo.id)).changed)
    }
    @Test fun blockedHeadRequiresExplicitResume(){
        val s=queued();val cmd=MiniAnnotationQueue.next(s,account,ack)
        val blocked=MiniAnnotationQueue.apply(s,account,ack,cmd,MiniAnnotationReply.Rejected(MiniAnnotationBlock.CONFLICT)).state
        assertEquals(MiniAnnotationNext.Blocked(MiniAnnotationBlock.CONFLICT),MiniAnnotationQueue.next(blocked,account,ack))
        assertFalse(MiniAnnotationQueue.resume(blocked,id(9),id(3)).changed)
        val resumed=MiniAnnotationQueue.resume(blocked,account,id(3))
        assertTrue(resumed.changed);assertEquals(cmd,MiniAnnotationQueue.next(resumed.state,account,ack))
    }
    @Test fun commentOnlyAndMultiplePhotosPreserveOrder(){
        val comment=queued(draft(photos=emptyList()))
        assertTrue(MiniAnnotationQueue.next(comment,account,ack) is MiniAnnotationNext.Append)
        val other=photo.copy(id=id(5));val s=queued(draft(photos=listOf(other,photo)))
        val cmd=MiniAnnotationQueue.next(s,account,ack) as MiniAnnotationNext.Upload
        assertEquals(other,cmd.photo)
        val next=MiniAnnotationQueue.apply(s,account,ack,cmd,MiniAnnotationReply.Accepted(other.id)).state
        assertEquals(photo,(MiniAnnotationQueue.next(next,account,ack) as MiniAnnotationNext.Upload).photo)
    }
    @Test fun invalidPayloadAndRepeatedPhotoIdDenied(){
        val empty=MiniAnnotationQueueState()
        for(d in listOf(draft().copy(comment=null,photos=emptyList()),draft().copy(comment="\u0000"),
            draft(photos=listOf(photo,photo)),draft(photos=listOf(photo.copy(sizeBytes=600001))),
            draft(photos=listOf(photo.copy(sha256="bad"))))){
            assertEquals(MiniAnnotationAdd.INVALID,MiniAnnotationQueue.add(empty,account,d).result)
        }
        val s=queued()
        assertEquals(MiniAnnotationAdd.CONFLICT,MiniAnnotationQueue.add(s,account,draft(9)).result)
        assertEquals(MiniAnnotationAdd.WRONG_ACCOUNT,MiniAnnotationQueue.add(s,id(9),draft()).result)
    }
    @Test fun boundsAndCorruptSnapshotFailClosed(){
        val s=MiniAnnotationQueueState((0 until 50).map{MiniAnnotationPending(draft(100+it,emptyList()))})
        assertTrue(MiniAnnotationQueue.validState(s))
        assertEquals(MiniAnnotationAdd.CAPACITY,MiniAnnotationQueue.add(s,account,draft(999,emptyList())).result)
        val bad=MiniAnnotationQueueState(listOf(MiniAnnotationPending(draft(),setOf(id(999)))))
        assertEquals(MiniAnnotationNext.InvalidQueue,MiniAnnotationQueue.next(bad,account,ack))
        assertFalse(MiniAnnotationQueue.canSwitchAccount(bad))
    }
}
