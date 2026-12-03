package ru.traksos.minidiagnostic

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object MiniRepairCredential {
    private const val ALIAS="traksos.mini.repair.download.v1"
    private val lock=Any()
    private fun file(c:Context)=AtomicFile(File(c.noBackupFilesDir,"mini-repair-download-key.bin"))
    private fun keystore()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    private fun secret(create:Boolean):SecretKey?{
        val ks=keystore()
        if(!ks.containsAlias(ALIAS)){
            if(!create)return null
            KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply{
                init(KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build())
            }.generateKey()
        }
        return keystore().getKey(ALIAS,null) as? SecretKey
    }
    fun save(c:Context,key:String):Boolean=synchronized(lock){
        runCatching{
            require(key.matches(Regex("[a-f0-9]{64}")))
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE,requireNotNull(secret(true)))
            val iv=cipher.iv;require(iv.size==12)
            val encrypted=iv+cipher.doFinal(key.toByteArray(Charsets.US_ASCII))
            val target=file(c);val out=target.startWrite()
            try{out.write(encrypted);target.finishWrite(out)}catch(e:Exception){target.failWrite(out);throw e}
            true
        }.getOrDefault(false)
    }
    fun read(c:Context):String?=synchronized(lock){
        runCatching{
            val bytes=file(c).openRead().use{input->
                val b=ByteArray(92);java.io.DataInputStream(input).readFully(b);require(input.read()==-1);b
            }
            require(bytes.size==92)
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,requireNotNull(secret(false)),GCMParameterSpec(128,bytes.copyOfRange(0,12)))
            String(cipher.doFinal(bytes.copyOfRange(12,bytes.size)),Charsets.US_ASCII).takeIf{it.matches(Regex("[a-f0-9]{64}"))}
        }.getOrNull()
    }
    fun clear(c:Context):Boolean=synchronized(lock){
        runCatching{file(c).delete();keystore().deleteEntry(ALIAS);true}.getOrDefault(false)
    }
}
