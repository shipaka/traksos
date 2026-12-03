package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.security.MessageDigest
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class MiniAnnotationVaultSnapshot(
    val accountId:String,val revision:String,val queue:MiniAnnotationQueueState,
    val photos:Map<String,ByteArray>,val savedDraft:MiniAnnotationDraft?=null,
    val receipts:MiniAnnotationReceiptHistory=MiniAnnotationReceiptHistory()
)

internal object MiniAnnotationVaultCodec {
    private const val MAGIC=0x4d415631
    private const val VERSION=3
    const val MAX_PLAIN=22_000_000
    const val MAX_ENVELOPE=MAX_PLAIN+32
    private fun uuid(s:String)=runCatching{UUID.fromString(s).toString()==s}.getOrDefault(false)
    private fun sha(b:ByteArray)=MessageDigest.getInstance("SHA-256").digest(b)
        .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
    fun valid(s:MiniAnnotationVaultSnapshot):Boolean {
        if(!uuid(s.accountId)||!uuid(s.revision)||!MiniAnnotationQueue.validState(s.queue)||
            s.queue.entries.any{it.draft.accountId!=s.accountId})return false
        val combined=MiniAnnotationQueueState(s.queue.entries+listOfNotNull(s.savedDraft?.let{MiniAnnotationPending(it)}))
        if(!MiniAnnotationQueue.validState(combined)||s.savedDraft?.let{it.accountId!=s.accountId}==true)return false
        if(!MiniAnnotationReceiptLedger.valid(s.receipts)||combined.entries.any{e->s.receipts.items.any{it.operationId==e.draft.operationId}})return false
        val refs=combined.entries.flatMap{it.draft.photos}
        if(s.photos.keys!=refs.map{it.id}.toSet())return false
        return refs.all{p->s.photos[p.id]?.let{it.size==p.sizeBytes&&sha(it)==p.sha256}==true}
    }
    fun clear(s:MiniAnnotationVaultSnapshot){s.photos.values.forEach{it.fill(0)}}
    fun encode(s:MiniAnnotationVaultSnapshot):ByteArray {
        require(valid(s))
        val out=ByteArrayOutputStream()
        DataOutputStream(out).use{d->
            d.writeInt(VERSION);d.writeUTF(s.accountId);d.writeUTF(s.revision)
            d.writeInt(s.queue.entries.size)
            val records=s.queue.entries+listOfNotNull(s.savedDraft?.let{MiniAnnotationPending(it)})
            // v2 carries one extra flag before records; draft is last and never sent by the worker.
            d.writeBoolean(s.savedDraft!=null)
            for(e in records){
                val a=e.draft
                d.writeUTF(a.reportId);d.writeUTF(a.operationId);d.writeLong(a.observedAt)
                d.writeBoolean(a.comment!=null);a.comment?.let{d.writeUTF(it)}
                d.writeUTF(e.blocked?.name.orEmpty());d.writeInt(a.photos.size)
                for(p in a.photos){
                    d.writeUTF(p.id);d.writeUTF(p.mediaType);d.writeInt(p.sizeBytes);d.writeUTF(p.sha256)
                    d.writeBoolean(p.id in e.uploaded);d.write(s.photos.getValue(p.id))
                }
            }
            d.writeBoolean(s.receipts.incomplete);d.writeInt(s.receipts.items.size)
            for(r in s.receipts.items){d.writeUTF(r.reportId);d.writeUTF(r.operationId);d.writeInt(r.photoCount)}
        }
        return out.toByteArray().also{require(it.size<=MAX_PLAIN)}
    }
    fun decode(raw:ByteArray,expectedAccount:String):MiniAnnotationVaultSnapshot {
        require(raw.size<=MAX_PLAIN&&uuid(expectedAccount))
        val photos=linkedMapOf<String,ByteArray>()
        try{
            return DataInputStream(ByteArrayInputStream(raw)).use{d->
                val version=d.readInt();require(version in 1..VERSION)
                val account=d.readUTF();require(account==expectedAccount)
                val revision=d.readUTF();val n=d.readInt();require(n in 0..MiniAnnotationQueue.MAX_ENTRIES)
                val hasDraft=if(version>=2)d.readBoolean() else false
                require(n+(if(hasDraft)1 else 0)<=MiniAnnotationQueue.MAX_ENTRIES)
                var total=0L
                val records=List(n+(if(hasDraft)1 else 0)){
                    val report=d.readUTF();val op=d.readUTF();val time=d.readLong()
                    val comment=if(d.readBoolean())d.readUTF() else null
                    val blocked=d.readUTF().let{if(it.isEmpty())null else MiniAnnotationBlock.valueOf(it)}
                    val count=d.readInt();require(count in 0..5)
                    val uploaded=mutableSetOf<String>()
                    val refs=List(count){
                        val id=d.readUTF();val mime=d.readUTF();val size=d.readInt();val sha=d.readUTF()
                        require(uuid(id)&&id !in photos&&size in 1000..MiniAnnotationQueue.MAX_PHOTO_BYTES)
                        total+=size;require(total<=MiniAnnotationQueue.MAX_TOTAL_BYTES)
                        if(d.readBoolean())uploaded.add(id)
                        val bytes=ByteArray(size);photos[id]=bytes;d.readFully(bytes)
                        MiniAnnotationPhoto(id,mime,size,sha)
                    }
                    MiniAnnotationPending(MiniAnnotationDraft(account,report,op,time,comment,refs),uploaded,blocked)
                }
                val receipts=if(version>=3){
                    val incomplete=d.readBoolean();val size=d.readInt();require(size in 0..MiniAnnotationReceiptLedger.MAX)
                    MiniAnnotationReceiptHistory(List(size){MiniAnnotationReceipt(d.readUTF(),d.readUTF(),d.readInt())},incomplete)
                }else MiniAnnotationReceiptHistory()
                require(d.read()==-1)
                val draft=if(hasDraft)records.last().also{require(it.uploaded.isEmpty()&&it.blocked==null)}.draft else null
                MiniAnnotationVaultSnapshot(account,revision,MiniAnnotationQueueState(records.take(n)),photos,draft,receipts).also{require(valid(it))}
            }
        }catch(e:Exception){photos.values.forEach{it.fill(0)};throw e}
    }
    private fun aad(account:String)="traksos-mini-annotation-vault-v1:$account".toByteArray(Charsets.UTF_8)
    fun seal(s:MiniAnnotationVaultSnapshot,key:SecretKey):ByteArray {
        val plain=encode(s)
        try{
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            // AndroidKeyStore generates the random IV itself; never supply an IV for encryption.
            cipher.init(Cipher.ENCRYPT_MODE,key)
            require(cipher.iv.size==12)
            cipher.updateAAD(aad(s.accountId))
            val encrypted=cipher.doFinal(plain)
            val out=ByteArrayOutputStream()
            DataOutputStream(out).use{it.writeInt(MAGIC);it.write(cipher.iv);it.write(encrypted)}
            return out.toByteArray().also{require(it.size<=MAX_ENVELOPE)}
        }finally{plain.fill(0)}
    }
    fun open(envelope:ByteArray,account:String,key:SecretKey):MiniAnnotationVaultSnapshot {
        require(uuid(account)&&envelope.size in 32..MAX_ENVELOPE)
        val d=DataInputStream(ByteArrayInputStream(envelope))
        require(d.readInt()==MAGIC)
        val iv=ByteArray(12);d.readFully(iv)
        val ciphertext=ByteArray(envelope.size-16);d.readFully(ciphertext)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,iv))
        cipher.updateAAD(aad(account))
        val plain=cipher.doFinal(ciphertext)
        try{return decode(plain,account)}finally{plain.fill(0)}
    }
}
