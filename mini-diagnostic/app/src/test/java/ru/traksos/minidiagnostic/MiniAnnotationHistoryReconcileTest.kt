package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationHistoryReconcileTest{
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1);private val report=id(2)
    private val empty=MiniAnnotationVaultSnapshot(account,id(3),MiniAnnotationQueueState(),emptyMap())
    private fun event(n:Int,comment:String="note")=MiniServerAnnotation(id(n),100,200,comment,emptyList())
    private fun history(vararg e:MiniServerAnnotation)=MiniServerAnnotationHistory(report,e.toList())
    private fun pending(n:Int)=MiniAnnotationPending(MiniAnnotationDraft(account,report,id(n),100,"note",emptyList()))
    @Test fun importsOnlyUnknownEvidenceAndRepeatsWithoutDuplicates(){
        val first=MiniAnnotationHistoryReconcile.plan(empty,history(event(5),event(6)))!!
        assertEquals(2,first.summary.imported)
        val second=MiniAnnotationHistoryReconcile.plan(empty.copy(receipts=first.receipts),history(event(5),event(6)))!!
        assertEquals(0,second.summary.imported);assertEquals(first.receipts,second.receipts)
        assertTrue(second.receipts.incomplete)
    }
    @Test fun matchedPendingIsNotRemovedOrImported(){
        val old=empty.copy(queue=MiniAnnotationQueueState(listOf(pending(5),pending(6))))
        val result=MiniAnnotationHistoryReconcile.plan(old,history(event(5),event(7)))!!
        assertEquals(1,result.summary.matchedPending);assertEquals(1,result.summary.notObservedPending)
        assertEquals(listOf(id(7)),result.receipts.items.map{it.operationId})
        assertEquals(2,old.queue.entries.size)
    }
    @Test fun conflictingPayloadSuppressesAllImports(){
        val old=empty.copy(queue=MiniAnnotationQueueState(listOf(pending(5))))
        val result=MiniAnnotationHistoryReconcile.plan(old,history(event(5,"changed"),event(7)))!!
        assertEquals(1,result.summary.conflicting);assertEquals(0,result.summary.imported)
        assertEquals(old.receipts,result.receipts)
    }
    @Test fun savedDraftCollisionIsNeverTreatedAsSent(){
        val old=empty.copy(savedDraft=pending(5).draft)
        val result=MiniAnnotationHistoryReconcile.plan(old,history(event(5)))!!
        assertEquals(1,result.summary.conflicting);assertTrue(result.receipts.items.isEmpty())
    }
    @Test fun existingReceiptCrossReportAndCountConflict(){
        val old=empty.copy(receipts=MiniAnnotationReceiptHistory(listOf(MiniAnnotationReceipt(id(9),id(5),0))))
        assertEquals(1,MiniAnnotationHistoryReconcile.plan(old,history(event(5)))!!.summary.conflicting)
        val count=old.copy(receipts=MiniAnnotationReceiptHistory(listOf(MiniAnnotationReceipt(report,id(5),1))))
        assertEquals(1,MiniAnnotationHistoryReconcile.plan(count,history(event(5)))!!.summary.conflicting)
    }
    @Test fun missingRemoteRowsDoNotDeleteHistoricalEvidence(){
        val old=empty.copy(receipts=MiniAnnotationReceiptHistory(listOf(MiniAnnotationReceipt(report,id(5),0))))
        assertEquals(old.receipts,MiniAnnotationHistoryReconcile.plan(old,history())!!.receipts)
    }
    @Test fun malformedDuplicateUnsortedAndOversizeHistoryDenied(){
        for(h in listOf(history(event(5),event(5)),history(event(6),event(5)),
            history(event(5).copy(acceptedAt=99)),history(event(5," ")),
            history(event(5).copy(photos=listOf(MiniServerPhoto(id(8),"unknown")))),
            MiniServerAnnotationHistory(report,(1000..1500).map{event(it)}))){
            assertNull(MiniAnnotationHistoryReconcile.plan(empty,h))
        }
    }
    @Test fun revokedPhotoReferenceStillRepresentsHistoricalAcceptance(){
        val e=event(5).copy(photos=listOf(MiniServerPhoto(id(8),"revoked")))
        val result=MiniAnnotationHistoryReconcile.plan(empty,history(e))!!
        assertEquals(1,result.receipts.items.single().photoCount)
    }
}
