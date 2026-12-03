package ru.traksos.minidiagnostic

import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationLocalCaptureTest{
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1);private val report=id(2);private val other=id(3);private val op=id(4)
    private val photoId=id(5)
    private fun photo(value:Byte=7)=MiniLocalPhoto(photoId,"image/jpeg",ByteArray(1200){value})
    private inner class Harness{
        var enabled=true;var active=true;var linkedAccount=account;var lease=false
        var known=setOf(report,other);var ack=emptySet<String>()
        var exists=false;var failRead=false;var failCommit=false;var allowCas=true
        var revisions=0;var reads=0;var enrolls=0
        var revision=id(6);var queue=MiniAnnotationQueueState()
        var photos=emptyMap<String,ByteArray>()
        val store=object:MiniLocalStore{
            override fun exists():Boolean{assertTrue(lease);return this@Harness.exists}
            override fun enroll(accountId:String):Boolean{
                assertTrue(lease);assertEquals(account,accountId);enrolls++;exists=true;return true
            }
            override fun read(accountId:String):MiniAnnotationVaultSnapshot{
                assertTrue(lease);reads++;if(failRead)error("unreadable")
                return MiniAnnotationVaultSnapshot(account,revision,queue,photos.mapValues{it.value.copyOf()})
            }
            override fun compareAndSet(accountId:String,revision:String,queue:MiniAnnotationQueueState,
                photos:Map<String,ByteArray>):String?{
                assertTrue(lease);assertEquals(account,accountId)
                if(!allowCas||revision!=this@Harness.revision)return null
                if(failCommit)error("uncertain commit")
                this@Harness.queue=queue;this@Harness.photos=photos.mapValues{it.value.copyOf()}
                this@Harness.revision=UUID.randomUUID().toString();revisions++;return this@Harness.revision
            }
        }
        val session=object:MiniLocalSession{
            override val accountId get()=linkedAccount
            override fun stillCurrent()=lease&&active
            override fun knowsReport(reportId:String)=reportId in known
            override fun reportAcknowledged(reportId:String)=reportId in ack
        }
        val capture=MiniAnnotationLocalCapture(MiniLocalSessionProvider{action->
            assertFalse(lease);lease=true
            try{action(session)}finally{lease=false}
        },store){enabled}
        fun enroll()=capture.enroll(account,report)
        fun add(comment:String?="note",p:List<MiniLocalPhoto> = listOf(photo()))=
            capture.enqueue(account,report,op,100,comment,p)
    }
    @Test fun explicitEnrollmentOnlyForKnownReport(){
        val h=Harness()
        assertEquals(MiniLocalCode.NOT_ENROLLED,h.capture.status(account,report).code)
        assertEquals(MiniLocalCode.NOT_ENROLLED,h.add().code)
        assertEquals(0,h.enrolls)
        assertEquals(MiniLocalCode.WRONG_REPORT,h.capture.enroll(account,id(99)).code)
        assertEquals(MiniLocalCode.ENROLLED,h.enroll().code)
        assertEquals(MiniLocalCode.READY,h.enroll().code)
        assertEquals(1,h.enrolls)
    }
    @Test fun originalBytesAndQueueAreOneDurableWrite(){
        val h=Harness();h.enroll();val input=photo()
        val r=h.add(p=listOf(input))
        assertEquals(MiniLocalCode.QUEUED,r.code);assertTrue(r.observed)
        assertEquals(1,h.revisions);assertEquals(1,r.rows.size)
        assertFalse(r.rows.single().reportAcknowledged)
        assertArrayEquals(input.bytes,h.photos.getValue(photoId))
        input.bytes.fill(0)
        assertTrue(h.photos.getValue(photoId).all{it==7.toByte()})
        assertTrue(MiniAnnotationVaultCodec.valid(MiniAnnotationVaultSnapshot(account,h.revision,h.queue,h.photos)))
    }
    @Test fun exactReplayDoesNotDuplicateAndChangedPayloadConflicts(){
        val h=Harness();h.enroll();h.add()
        assertEquals(MiniLocalCode.ALREADY_QUEUED,h.add().code)
        assertEquals(MiniLocalCode.CONFLICT,h.add(comment="changed").code)
        assertEquals(MiniLocalCode.CONFLICT,h.add(p=listOf(photo(8))).code)
        assertEquals(1,h.revisions);assertEquals(1,h.queue.entries.size)
    }
    @Test fun unknownForeignAndInactiveScopesNeverReadOrEnroll(){
        val h=Harness();h.linkedAccount=other
        assertEquals(MiniLocalCode.INACTIVE,h.enroll().code)
        h.linkedAccount=account;h.active=false
        assertEquals(MiniLocalCode.INACTIVE,h.add().code)
        h.active=true;h.known=emptySet()
        assertEquals(MiniLocalCode.WRONG_REPORT,h.enroll().code)
        h.enabled=false;assertEquals(MiniLocalCode.INACTIVE,h.enroll().code)
        assertEquals(0,h.reads);assertEquals(0,h.enrolls)
    }
    @Test fun invalidPhotosAndCommentsNeverCommit(){
        val h=Harness();h.enroll()
        assertEquals(MiniLocalCode.INVALID,h.add(p=listOf(photo(),photo())).code)
        assertEquals(MiniLocalCode.INVALID,h.add(p=listOf(MiniLocalPhoto(photoId,"image/png",ByteArray(999)))).code)
        assertEquals(MiniLocalCode.INVALID,h.add(comment=" ",p=emptyList()).code)
        assertEquals(MiniLocalCode.INVALID,h.add(comment="x".repeat(2001),p=emptyList()).code)
        assertEquals(0,h.revisions)
    }
    @Test fun failuresNeverPretendQueueIsEmptyOrSaved(){
        val h=Harness();h.enroll();h.allowCas=false
        val busy=h.add();assertEquals(MiniLocalCode.BUSY,busy.code);assertFalse(busy.observed)
        h.allowCas=true;h.failCommit=true
        val failed=h.add();assertEquals(MiniLocalCode.STORAGE_FAILURE,failed.code);assertFalse(failed.observed)
        h.failCommit=false;h.add();h.failRead=true
        assertFalse(h.capture.status(account,report).observed)
        assertEquals(1,h.queue.entries.size)
    }
    @Test fun reportViewIsScopedAndAcknowledgedReportIsNotAnnotationAck(){
        val h=Harness();h.enroll();h.add();h.ack=setOf(report)
        val r=h.capture.status(account,report)
        assertTrue(r.rows.single().reportAcknowledged);assertEquals(1,r.totalPending)
        val o=h.capture.status(account,other)
        assertTrue(o.observed);assertTrue(o.rows.isEmpty());assertEquals(1,o.totalPending)
    }
    @Test fun resumeOnlyExactBlockedHeadRetainsOriginalPhotoAndId(){
        val h=Harness();h.enroll();h.add()
        h.queue=MiniAnnotationQueueState(listOf(h.queue.entries.single().copy(blocked=MiniAnnotationBlock.CONFLICT)))
        assertEquals(MiniLocalCode.NOTHING_TO_RESUME,h.capture.resume(account,other,op).code)
        assertEquals(MiniLocalCode.NOTHING_TO_RESUME,h.capture.resume(account,report,id(99)).code)
        assertEquals(MiniLocalCode.RESUMED,h.capture.resume(account,report,op).code)
        assertNull(h.queue.entries.single().blocked)
        assertEquals(op,h.queue.entries.single().draft.operationId)
        assertArrayEquals(photo().bytes,h.photos.getValue(photoId))
    }
    @Test fun vanishedReceiptDoesNotInventReportOwnership(){
        val h=Harness();h.enroll();h.add();h.known=emptySet()
        val r=h.capture.status(account,report)
        assertEquals(MiniLocalCode.WRONG_REPORT,r.code);assertFalse(r.observed)
        assertEquals(1,h.queue.entries.size)
    }
}
