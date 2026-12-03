package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.security.MessageDigest
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationReceiptLedgerTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1)
    private val report=id(2)
    private val operation=id(3)
    private val bytes=ByteArray(1200){7}
    private val sha=MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
    private val photo=MiniAnnotationPhoto(id(4),"image/png",bytes.size,sha)
    private val draft=MiniAnnotationDraft(account,report,operation,100,"note",listOf(photo))
    private val head=MiniAnnotationPending(draft,setOf(photo.id))
    private val snapshot=MiniAnnotationVaultSnapshot(account,id(5),
        MiniAnnotationQueueState(listOf(head)),mapOf(photo.id to bytes),
        receipts=MiniAnnotationReceiptHistory(incomplete=false))
    private val command=MiniAnnotationNext.Append(draft)

    @Test fun exactFinalAckRemovesHeadAndRecordsReceiptInSameSnapshot(){
        val next=MiniAnnotationReceiptLedger.accept(snapshot,command,operation)!!
        assertTrue(next.queue.entries.isEmpty())
        assertTrue(next.photos.isEmpty())
        assertEquals(listOf(MiniAnnotationReceipt(report,operation,1)),next.receipts.items)
        assertFalse(next.receipts.incomplete)
        assertTrue(MiniAnnotationVaultCodec.valid(next))
        assertEquals(listOf(head),snapshot.queue.entries)
        assertTrue(snapshot.receipts.items.isEmpty())
    }

    @Test fun finalAckRequiresExactHeadAndAllPhotosAndNoBlock(){
        assertNull(MiniAnnotationReceiptLedger.accept(snapshot,command,id(99)))
        assertNull(MiniAnnotationReceiptLedger.accept(snapshot,
            MiniAnnotationNext.Append(draft.copy(reportId=id(99))),operation))
        for(invalidHead in listOf(head.copy(uploaded=emptySet()),head.copy(blocked=MiniAnnotationBlock.CONFLICT))){
            val old=snapshot.copy(queue=MiniAnnotationQueueState(listOf(invalidHead)))
            assertNull(MiniAnnotationReceiptLedger.accept(old,command,operation))
        }
        assertNull(MiniAnnotationReceiptLedger.accept(snapshot.copy(queue=MiniAnnotationQueueState(),
            photos=emptyMap()),command,operation))
    }

    @Test fun receiptReplayDoesNotRequeueOrClaimUnrelatedReport(){
        val next=MiniAnnotationReceiptLedger.accept(snapshot,command,operation)!!
        assertNull(MiniAnnotationReceiptLedger.accept(next,command,operation))
        assertEquals(MiniLocalCode.SERVER_ACKNOWLEDGED,
            MiniAnnotationDraftRecovery.promote(next,report,operation).code)
        assertEquals(MiniLocalCode.CONFLICT,
            MiniAnnotationDraftRecovery.promote(next,id(99),operation).code)
        assertEquals(MiniLocalCode.CONFLICT,
            MiniAnnotationDraftRecovery.save(next,report,operation,100,"note",
                listOf(MiniLocalPhoto(photo.id,photo.mediaType,bytes))).code)
    }

    @Test fun unrelatedQueueAndSavedDraftArePreserved(){
        val other=MiniAnnotationDraft(account,id(10),id(11),101,"queued",emptyList())
        val pendingDraft=MiniAnnotationDraft(account,id(12),id(13),102,"saved",emptyList())
        val old=snapshot.copy(queue=MiniAnnotationQueueState(listOf(head,MiniAnnotationPending(other))),
            savedDraft=pendingDraft)
        val next=MiniAnnotationReceiptLedger.accept(old,command,operation)!!
        assertEquals(listOf(MiniAnnotationPending(other)),next.queue.entries)
        assertEquals(pendingDraft,next.savedDraft)
    }

    @Test fun cappedHistoryMakesCoverageIncomplete(){
        val full=MiniAnnotationReceiptHistory((1000 until 1000+MiniAnnotationReceiptLedger.MAX).map{
            MiniAnnotationReceipt(report,id(it),0)},incomplete=false)
        val next=MiniAnnotationReceiptLedger.accept(snapshot.copy(receipts=full),command,operation)!!
        assertTrue(next.receipts.incomplete)
        assertEquals(MiniAnnotationReceiptLedger.MAX,next.receipts.items.size)
        assertFalse(next.receipts.items.any{it.operationId==id(1000)})
        assertEquals(operation,next.receipts.items.last().operationId)
    }

    @Test fun invalidReceiptOrOverlapFailsClosed(){
        val receipt=MiniAnnotationReceipt(report,id(99),0)
        assertFalse(MiniAnnotationReceiptLedger.valid(MiniAnnotationReceiptHistory(listOf(receipt,receipt))))
        assertFalse(MiniAnnotationReceiptLedger.valid(MiniAnnotationReceiptHistory(listOf(receipt.copy(photoCount=6)))))
        assertFalse(MiniAnnotationVaultCodec.valid(snapshot.copy(receipts=
            MiniAnnotationReceiptHistory(listOf(receipt.copy(operationId=operation))))))
    }

    @Test fun encryptedReceiptRoundTripKeepsHistoryAndDoesNotInventPhotoBytes(){
        val next=MiniAnnotationReceiptLedger.accept(snapshot,command,operation)!!
        val key=SecretKeySpec(ByteArray(32){9},"AES")
        val restored=MiniAnnotationVaultCodec.open(MiniAnnotationVaultCodec.seal(next,key),account,key)
        assertEquals(next.receipts,restored.receipts)
        assertTrue(restored.photos.isEmpty())
        assertTrue(restored.queue.entries.isEmpty())
        try{MiniAnnotationVaultCodec.open(MiniAnnotationVaultCodec.seal(next,key),id(99),key)
            fail("foreign account")}catch(_:Exception){}
    }

    @Test fun v1AndV2LegacyReadNeverFabricateReceipts(){
        for(version in listOf(1,2)){
            val out=ByteArrayOutputStream()
            DataOutputStream(out).use{d->
                d.writeInt(version);d.writeUTF(account);d.writeUTF(id(5));d.writeInt(0)
                if(version==2)d.writeBoolean(false)
            }
            val decoded=MiniAnnotationVaultCodec.decode(out.toByteArray(),account)
            assertTrue(decoded.receipts.incomplete)
            assertTrue(decoded.receipts.items.isEmpty())
        }
    }
}
