package ru.traksos.minidiagnostic

import java.security.MessageDigest
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationVaultCodecTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1)
    private val key=SecretKeySpec(ByteArray(32){7},"AES")
    private val bytes=ByteArray(1200){(it%251).toByte()}
    private val digest=MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
    private val photo=MiniAnnotationPhoto(id(4),"image/png",bytes.size,digest)
    private val draft=MiniAnnotationDraft(account,id(2),id(3),100,"private comment",listOf(photo))
    private val snapshot=MiniAnnotationVaultSnapshot(account,id(5),
        MiniAnnotationQueueState(listOf(MiniAnnotationPending(draft,setOf(photo.id),MiniAnnotationBlock.ACCESS))),
        mapOf(photo.id to bytes))
    private fun fails(block:()->Unit){
        try{block()}catch(_:Exception){return}
        fail("Expected failure")
    }
    @Test fun codecRetainsQueueAndOriginalBytes(){
        val restored=MiniAnnotationVaultCodec.decode(MiniAnnotationVaultCodec.encode(snapshot),account)
        assertEquals(snapshot.queue,restored.queue);assertEquals(snapshot.revision,restored.revision)
        assertArrayEquals(bytes,restored.photos.getValue(photo.id))
    }
    @Test fun encryptionAuthenticatesAccountAndUsesFreshIv(){
        val a=MiniAnnotationVaultCodec.seal(snapshot,key);val b=MiniAnnotationVaultCodec.seal(snapshot,key)
        assertFalse(a.contentEquals(b))
        assertFalse(a.toString(Charsets.ISO_8859_1).contains("private comment"))
        val restored=MiniAnnotationVaultCodec.open(a,account,key)
        assertEquals(snapshot.queue,restored.queue);assertArrayEquals(bytes,restored.photos.getValue(photo.id))
        fails{MiniAnnotationVaultCodec.open(a,id(9),key)}
    }
    @Test fun wrongKeyAndTamperDeny(){
        val a=MiniAnnotationVaultCodec.seal(snapshot,key)
        fails{MiniAnnotationVaultCodec.open(a,account,SecretKeySpec(ByteArray(32){8},"AES"))}
        a[a.lastIndex]=(a.last().toInt() xor 1).toByte()
        fails{MiniAnnotationVaultCodec.open(a,account,key)}
    }
    @Test fun missingExtraOrChangedBytesDeny(){
        for(p in listOf(emptyMap(),mapOf(photo.id to ByteArray(bytes.size)),
            mapOf(photo.id to bytes,id(9) to bytes))){
            assertFalse(MiniAnnotationVaultCodec.valid(snapshot.copy(photos=p)))
            fails{MiniAnnotationVaultCodec.encode(snapshot.copy(photos=p))}
        }
    }
    @Test fun malformedOrTrailingSnapshotDeny(){
        val raw=MiniAnnotationVaultCodec.encode(snapshot)
        fails{MiniAnnotationVaultCodec.decode(raw.copyOf(raw.size-1),account)}
        fails{MiniAnnotationVaultCodec.decode(raw+byteArrayOf(0),account)}
        fails{MiniAnnotationVaultCodec.decode(raw,id(9))}
    }
    @Test fun invalidQueueOrRevisionDeny(){
        assertFalse(MiniAnnotationVaultCodec.valid(snapshot.copy(revision="bad")))
        assertFalse(MiniAnnotationVaultCodec.valid(snapshot.copy(accountId=id(9))))
        assertFalse(MiniAnnotationVaultCodec.valid(snapshot.copy(queue=MiniAnnotationQueueState(
            listOf(MiniAnnotationPending(draft,setOf(id(9))))))))
    }
    @Test fun emptyQueueRoundTripsWithoutPhotos(){
        val empty=snapshot.copy(queue=MiniAnnotationQueueState(),photos=emptyMap())
        val restored=MiniAnnotationVaultCodec.open(MiniAnnotationVaultCodec.seal(empty,key),account,key)
        assertTrue(restored.queue.entries.isEmpty());assertTrue(restored.photos.isEmpty())
    }
}
