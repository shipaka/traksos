package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationDraftRecoveryTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1);private val report=id(2);private val operation=id(3)
    private val key=SecretKeySpec(ByteArray(32){7},"AES")
    private val empty=MiniAnnotationVaultSnapshot(account,id(4),MiniAnnotationQueueState(),emptyMap())
    private fun photo(n:Int=5,value:Byte=7)=MiniLocalPhoto(id(n),"image/png",ByteArray(1200){value})
    private fun save(s:MiniAnnotationVaultSnapshot=empty,p:MiniLocalPhoto=photo())=
        MiniAnnotationDraftRecovery.save(s,report,operation,100,"note",listOf(p))
    @Test fun encryptedRecoveryKeepsOriginalBytesButWorkerSeesNoCommand(){
        val saved=save().snapshot!!
        val restored=MiniAnnotationVaultCodec.open(MiniAnnotationVaultCodec.seal(saved,key),account,key)
        assertEquals(saved.savedDraft,restored.savedDraft)
        assertArrayEquals(photo().bytes,restored.photos.getValue(id(5)))
        assertEquals(MiniAnnotationNext.Idle,MiniAnnotationQueue.next(restored.queue,account,setOf(report)))
    }
    @Test fun exactSaveReplayIsNoOpAndPayloadChangeConflicts(){
        val saved=save().snapshot!!
        val replay=save(saved)
        assertEquals(MiniLocalCode.DRAFT_SAVED,replay.code);assertNull(replay.snapshot)
        assertEquals(MiniLocalCode.CONFLICT,save(saved,photo(value=8)).code)
        assertEquals(MiniLocalCode.CONFLICT,MiniAnnotationDraftRecovery.save(saved,id(8),id(9),100,"other",emptyList()).code)
    }
    @Test fun promotionMovesSameOperationAndBytesWithoutSecondCopyOrDuplicate(){
        val saved=save().snapshot!!
        val promoted=MiniAnnotationDraftRecovery.promote(saved,report,operation)
        assertEquals(MiniLocalCode.QUEUED,promoted.code)
        val state=promoted.snapshot!!
        assertNull(state.savedDraft)
        assertEquals(operation,state.queue.entries.single().draft.operationId)
        assertArrayEquals(photo().bytes,state.photos.getValue(id(5)))
        assertEquals(MiniLocalCode.ALREADY_QUEUED,MiniAnnotationDraftRecovery.promote(state,report,operation).code)
        val drained=state.copy(queue=MiniAnnotationQueueState(),photos=emptyMap())
        assertEquals(MiniLocalCode.NO_DRAFT,MiniAnnotationDraftRecovery.promote(drained,report,operation).code)
    }
    @Test fun wrongReportOrOperationCannotPromoteOrDiscard(){
        val saved=save().snapshot!!
        for((r,o) in listOf(id(9) to operation,report to id(9))){
            assertEquals(MiniLocalCode.CONFLICT,MiniAnnotationDraftRecovery.promote(saved,r,o).code)
            assertEquals(MiniLocalCode.CONFLICT,MiniAnnotationDraftRecovery.discard(saved,r,o).code)
        }
    }
    @Test fun discardRemovesOnlyDraftPhotosAndLeavesQueue(){
        val queued=MiniAnnotationDraftRecovery.promote(save().snapshot!!,report,operation).snapshot!!
        val next=MiniAnnotationDraftRecovery.save(queued,report,id(8),200,"second",listOf(photo(9))).snapshot!!
        val discarded=MiniAnnotationDraftRecovery.discard(next,report,id(8)).snapshot!!
        assertEquals(queued.queue,discarded.queue)
        assertEquals(setOf(id(5)),discarded.photos.keys);assertNull(discarded.savedDraft)
    }
    @Test fun draftReservesCapacityWithinExistingQueueAndRejectsSharedIds(){
        val rows=(10 until 60).map{MiniAnnotationPending(MiniAnnotationDraft(account,report,id(it),100,"note",emptyList()))}
        val full=empty.copy(queue=MiniAnnotationQueueState(rows))
        assertEquals(MiniLocalCode.CAPACITY,save(full).code)
        val queued=MiniAnnotationDraftRecovery.promote(save().snapshot!!,report,operation).snapshot!!
        assertEquals(MiniLocalCode.CONFLICT,MiniAnnotationDraftRecovery.save(queued,report,id(9),100,"other",listOf(photo())).code)
    }
    @Test fun versionOneEmptyAndNonemptyFixturesRemainReadable(){
        for(hasRow in listOf(false,true)){
            val out=ByteArrayOutputStream()
            DataOutputStream(out).use{d->
                d.writeInt(1);d.writeUTF(account);d.writeUTF(id(4));d.writeInt(if(hasRow)1 else 0)
                if(hasRow){
                    d.writeUTF(report);d.writeUTF(operation);d.writeLong(100)
                    d.writeBoolean(true);d.writeUTF("legacy");d.writeUTF("");d.writeInt(0)
                }
            }
            val decoded=MiniAnnotationVaultCodec.decode(out.toByteArray(),account)
            assertNull(decoded.savedDraft)
            assertEquals(if(hasRow)1 else 0,decoded.queue.entries.size)
            assertEquals(decoded.queue,MiniAnnotationVaultCodec.decode(MiniAnnotationVaultCodec.encode(decoded),account).queue)
        }
    }
    @Test fun invalidCombinedSnapshotAndWrongAccountFailClosed(){
        val saved=save().snapshot!!
        assertFalse(MiniAnnotationVaultCodec.valid(saved.copy(photos=emptyMap())))
        assertFalse(MiniAnnotationVaultCodec.valid(saved.copy(savedDraft=saved.savedDraft!!.copy(accountId=id(9)))))
        assertFalse(MiniAnnotationVaultCodec.valid(saved.copy(queue=MiniAnnotationQueueState(listOf(MiniAnnotationPending(saved.savedDraft!!))))))
        val sealed=MiniAnnotationVaultCodec.seal(saved,key)
        try{MiniAnnotationVaultCodec.open(sealed,id(9),key);fail("foreign account")}catch(_:Exception){}
    }
}
