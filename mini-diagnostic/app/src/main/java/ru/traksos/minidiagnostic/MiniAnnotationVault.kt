package ru.traksos.minidiagnostic

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.io.ByteArrayOutputStream
import java.security.KeyStore
import java.util.UUID
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

// Internal unmounted candidate. One process-wide lock; caller must also
// serialize account lifecycle and workers with MiniPrivateHistory.
internal object MiniAnnotationVault {
    private const val ALIAS="traksos.mini.annotation.vault.v1"
    private const val NAME="mini_annotation_vault_v1.bin"
    private val lock=Any()
    private fun file(c:Context)=AtomicFile(File(c.applicationContext.noBackupFilesDir,NAME))
    private fun artifacts(c:Context):Boolean {
        val dir=c.applicationContext.noBackupFilesDir
        return listOf(NAME,"$NAME.bak","$NAME.new").any{File(dir,it).exists()}
    }
    // Key-only or file-only state may be a failed enrollment; never treat
    // either as safe to discard or silently migrate to another account.
    fun hasLocalState(c:Context):Boolean=synchronized(lock){
        artifacts(c)||keystore().containsAlias(ALIAS)
    }
    private fun keystore()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    private fun key():SecretKey {
        return (keystore().getKey(ALIAS,null) as? SecretKey)
            ?.takeIf{it.algorithm.equals("AES",true)}?:error("mini_vault_key_unavailable")
    }
    private fun readEnvelope(f:AtomicFile):ByteArray = f.openRead().use{stream->
        val out=ByteArrayOutputStream();val buffer=ByteArray(8192)
        while(true){
            val n=stream.read(buffer)
            if(n<0)break
            require(n>0&&out.size()+n<=MiniAnnotationVaultCodec.MAX_ENVELOPE)
            out.write(buffer,0,n)
        }
        out.toByteArray()
    }
    private fun loadLocked(c:Context,account:String):MiniAnnotationVaultSnapshot =
        MiniAnnotationVaultCodec.open(readEnvelope(file(c)),account,key())
    private fun writeLocked(c:Context,s:MiniAnnotationVaultSnapshot,k:SecretKey){
        val f=file(c);val bytes=MiniAnnotationVaultCodec.seal(s,k)
        val stream=f.startWrite()
        try{
            stream.write(bytes);f.finishWrite(stream)
        }catch(e:Exception){f.failWrite(stream);throw e}
        // AtomicFile.finishWrite may log a failed rename rather than throw.
        // Confirm exact authenticated persisted revision before returning ACK.
        val persisted=MiniAnnotationVaultCodec.open(readEnvelope(f),s.accountId,k)
        try{check(persisted.revision==s.revision&&persisted.queue==s.queue)}
        finally{MiniAnnotationVaultCodec.clear(persisted)}
    }
    // Explicit enrollment only. Never replace a missing/corrupt snapshot or key.
    // Crash between key generation and first write leaves a blocked vault,
    // requiring a reviewed recovery path; never silently create an empty queue.
    fun initialize(c:Context,account:String):Boolean=synchronized(lock){
        require(UUID.fromString(account).toString()==account)
        if(artifacts(c)||keystore().containsAlias(ALIAS))return@synchronized false
        val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true).build())
        val k=generator.generateKey()
        writeLocked(c,MiniAnnotationVaultSnapshot(account,UUID.randomUUID().toString(),
            MiniAnnotationQueueState(),emptyMap()),k)
        true
    }
    // No missing-file-to-empty fallback. Caller owns the returned photo buffers.
    fun read(c:Context,account:String):MiniAnnotationVaultSnapshot=synchronized(lock){loadLocked(c,account)}
    // Persist queue and all referenced bytes as one atomic encrypted snapshot.
    // Returns a new revision only after confirmed write. On any failure stop
    // sending and re-read; do not infer that the old snapshot is still present.
    // Caller must supply the state produced by the pure queue transitions.
    fun compareAndSet(c:Context,account:String,expectedRevision:String,
        queue:MiniAnnotationQueueState,photos:Map<String,ByteArray>):String?=synchronized(lock){
        val old=loadLocked(c,account)
        try{
            if(old.revision!=expectedRevision)return@synchronized null
            val copy=photos.mapValues{it.value.copyOf()}
            val next=MiniAnnotationVaultSnapshot(account,UUID.randomUUID().toString(),queue,copy)
            try{
                require(MiniAnnotationVaultCodec.valid(next))
                // Retained photo IDs cannot silently change their original bytes.
                for((id,bytes) in next.photos){
                    old.photos[id]?.let{require(it.contentEquals(bytes))}
                }
                writeLocked(c,next,key());next.revision
            }finally{MiniAnnotationVaultCodec.clear(next)}
        }finally{MiniAnnotationVaultCodec.clear(old)}
    }
}
