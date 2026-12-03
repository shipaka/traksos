package ru.traksos.minidiagnostic

import java.security.MessageDigest
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationSyncTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1);private val report=id(2)
    private val bytes=ByteArray(1200){7}
    private val sha=MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
    private val photo=MiniAnnotationPhoto(id(4),"image/png",bytes.size,sha)
    private val draft=MiniAnnotationDraft(account,report,id(3),100,"note",listOf(photo))
    private inner class Harness {
        var queue=MiniAnnotationQueueState(listOf(MiniAnnotationPending(draft)))
        var revision=id(5)
        var receipts=MiniAnnotationReceiptHistory(incomplete=false)
        var failFinalCommit=false
        var photos=mapOf(photo.id to bytes.copyOf())
        var ack=setOf(report)
        var current=true
        var enabled=true
        var stopped=false
        var casAllowed=true
        var failWrite=false
        var sendCount=0
        var commits=0
        var lease=false
        var onSend:((MiniAnnotationNext)->MiniAnnotationReply)?=null
        val commands=mutableListOf<MiniAnnotationNext>()
        val store=object:MiniAnnotationReceiptStore{
            override fun read(accountId:String):MiniAnnotationVaultSnapshot{
                assertTrue(lease);assertEquals(account,accountId)
                return MiniAnnotationVaultSnapshot(account,revision,queue,photos.mapValues{it.value.copyOf()},receipts=receipts)
            }
            override fun compareAndSet(accountId:String,revision:String,
                queue:MiniAnnotationQueueState,photos:Map<String,ByteArray>):String?{
                assertTrue(lease);assertEquals(account,accountId)
                if(failWrite)error("uncertain write")
                if(!casAllowed||revision!=this@Harness.revision)return null
                this@Harness.queue=queue;this@Harness.photos=photos.mapValues{it.value.copyOf()}
                this@Harness.revision=UUID.randomUUID().toString();commits++
                return this@Harness.revision
            }
            override fun compareAndSetAccepted(accountId:String,revision:String,command:MiniAnnotationNext.Append,ackId:String):String?{
                assertTrue(lease);assertEquals(account,accountId)
                if(failFinalCommit)error("uncertain final commit")
                if(!casAllowed||revision!=this@Harness.revision)return null
                val old=MiniAnnotationVaultSnapshot(account,revision,queue,photos,receipts=receipts)
                val next=MiniAnnotationReceiptLedger.accept(old,command,ackId)?:return null
                queue=next.queue;photos=next.photos.mapValues{it.value.copyOf()};receipts=next.receipts
                this@Harness.revision=UUID.randomUUID().toString();commits++
                return this@Harness.revision
            }
        }
        val session=object:MiniAnnotationSession{
            override val credential=MiniAnnotationCredential(account,"a".repeat(64))
            override fun stillCurrent()=current&&lease
            override fun acknowledgedReports()=ack
        }
        val sync=MiniAnnotationSync(MiniAnnotationSessionProvider{action->
            assertFalse(lease);lease=true
            try{action(session)}finally{lease=false}
        },store,MiniAnnotationSender{credential,command,data,fence->
            assertEquals(account,credential.accountId);assertTrue(lease);assertTrue(fence())
            commands.add(command);sendCount++
            if(command is MiniAnnotationNext.Upload)assertArrayEquals(bytes,data)
            if(command is MiniAnnotationNext.Append)assertTrue(photo.id in queue.entries.first().uploaded)
            onSend?.invoke(command)?:when(command){
                is MiniAnnotationNext.Upload->MiniAnnotationReply.Accepted(command.photo.id)
                is MiniAnnotationNext.Append->MiniAnnotationReply.Accepted(command.draft.operationId)
                else->error("unexpected command")
            }
        }){enabled}
        fun run()=sync.drain{stopped}
    }
    @Test fun uploadAckIsPersistedBeforeAppendAndThenBytesRemoved(){
        val h=Harness()
        assertEquals(MiniAnnotationSyncResult.IDLE,h.run())
        assertEquals(2,h.commits);assertEquals(2,h.sendCount)
        assertTrue(h.commands[0] is MiniAnnotationNext.Upload);assertTrue(h.commands[1] is MiniAnnotationNext.Append)
        assertTrue(h.queue.entries.isEmpty());assertTrue(h.photos.isEmpty())
        assertEquals(listOf(MiniAnnotationReceipt(report,draft.operationId,1)),h.receipts.items)
    }
    @Test fun failedFinalCommitRetainsExactReplayAndOriginalBytes(){
        val h=Harness();h.failFinalCommit=true
        assertEquals(MiniAnnotationSyncResult.LOCAL_FAILURE,h.run())
        assertEquals(1,h.commits);assertTrue(h.receipts.items.isEmpty())
        assertArrayEquals(bytes,h.photos.getValue(photo.id))
        h.failFinalCommit=false
        assertEquals(MiniAnnotationSyncResult.IDLE,h.run())
        assertEquals(h.commands[1],h.commands[2]);assertEquals(1,h.receipts.items.size)
    }
    @Test fun missingReportReceiptWaitsWithoutNetwork(){
        val h=Harness();h.ack=emptySet()
        assertEquals(MiniAnnotationSyncResult.WAIT_REPORT,h.run());assertEquals(0,h.sendCount)
    }
    @Test fun transientErrorRetainsExactOriginalCommand(){
        val h=Harness();h.onSend={MiniAnnotationReply.Retry}
        assertEquals(MiniAnnotationSyncResult.RETRY,h.run());assertEquals(0,h.commits)
        assertEquals(MiniAnnotationSyncResult.RETRY,h.run())
        assertEquals(h.commands[0],h.commands[1]);assertArrayEquals(bytes,h.photos.getValue(photo.id))
    }
    @Test fun permanentErrorIsPersistedAndDoesNotSendAgain(){
        val h=Harness();h.onSend={MiniAnnotationReply.Rejected(MiniAnnotationBlock.CONFLICT)}
        assertEquals(MiniAnnotationSyncResult.BLOCKED,h.run());assertEquals(1,h.commits)
        assertEquals(MiniAnnotationBlock.CONFLICT,h.queue.entries.first().blocked)
        assertEquals(MiniAnnotationSyncResult.BLOCKED,h.run());assertEquals(1,h.sendCount)
    }
    @Test fun casConflictStopsBeforeNextNetworkOperation(){
        val h=Harness();h.casAllowed=false
        assertEquals(MiniAnnotationSyncResult.RETRY,h.run());assertEquals(1,h.sendCount)
        assertEquals(0,h.commits);assertTrue(h.queue.entries.first().uploaded.isEmpty())
    }
    @Test fun wrongAckAndUncertainWriteStopWithoutDeletingBytes(){
        val h=Harness();h.onSend={MiniAnnotationReply.Accepted(id(99))}
        assertEquals(MiniAnnotationSyncResult.LOCAL_FAILURE,h.run());assertEquals(0,h.commits)
        val g=Harness();g.failWrite=true
        assertEquals(MiniAnnotationSyncResult.LOCAL_FAILURE,g.run());assertEquals(1,g.sendCount)
        assertArrayEquals(bytes,g.photos.getValue(photo.id))
    }
    @Test fun staleLeaseCancellationAndLostReportAckPreventCommit(){
        for(mode in 0..2){
            val h=Harness()
            h.onSend={
                when(mode){0->h.current=false;1->h.stopped=true;else->h.ack=emptySet()}
                MiniAnnotationReply.Accepted(photo.id)
            }
            assertEquals(MiniAnnotationSyncResult.RETRY,h.run());assertEquals(0,h.commits)
        }
    }
    @Test fun disabledStoppedAndCorruptStorageNeverSend(){
        val h=Harness();h.enabled=false;assertEquals(MiniAnnotationSyncResult.INACTIVE,h.run())
        h.enabled=true;h.stopped=true;assertEquals(MiniAnnotationSyncResult.RETRY,h.run())
        h.stopped=false;h.photos=emptyMap();assertEquals(MiniAnnotationSyncResult.LOCAL_FAILURE,h.run())
        assertEquals(0,h.sendCount)
    }
}
