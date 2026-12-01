package ru.traksos.minidiagnostic

import android.security.keystore.KeyProperties
import android.security.keystore.KeyProtection
import java.security.KeyStore
import java.util.Locale
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

// Local key storage primitive, not an enrollment channel. Only a future trusted
// physical provisioning workflow may call importNew; never import a BLE-supplied key.
object MiniAdapterKeyStore {
    private const val PREFIX="traksos.mini.adapter.v1."
    internal fun alias(id:ByteArray):String {
        require(id.size==MiniAdapterAuth.ID_SIZE)
        return PREFIX+id.joinToString(""){String.format(Locale.ROOT,"%02x",it.toInt() and 255)}
    }
    internal fun bindingIds(aliases:List<String>):List<String> =
        aliases.asSequence().filter{it.startsWith(PREFIX)}
            .map{it.removePrefix(PREFIX)}.filter{it.matches(Regex("[0-9a-f]{32}"))&&it.any{c->c!='0'}}
            .distinct().sorted().toList()
    @Synchronized internal fun listIds():List<String> {
        val ks=store()
        return bindingIds(java.util.Collections.list(ks.aliases())).filter{hex->
            val id=hex.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
            (ks.getKey(alias(id),null) as? SecretKey)?.algorithm?.equals(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,true)==true
        }
    }
    private fun store()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    @Synchronized fun find(id:ByteArray):SecretKey? {
        val key=store().getKey(alias(id),null) as? SecretKey ?:return null
        return key.takeIf{it.algorithm.equals(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,true)}
    }
    // Does not overwrite an existing binding. The provisioning caller is responsible
    // for erasing its original secret buffer and verifying device identity physically.
    @Synchronized internal fun importNew(id:ByteArray,secret:ByteArray):Boolean {
        require(secret.size==32)
        val name=alias(id)
        val ks=store()
        if(ks.containsAlias(name))return false
        val copy=secret.copyOf()
        try {
            val protection=KeyProtection.Builder(KeyProperties.PURPOSE_SIGN)
                .setDigests(KeyProperties.DIGEST_SHA256).build()
            ks.setEntry(name,KeyStore.SecretKeyEntry(SecretKeySpec(copy,KeyProperties.KEY_ALGORITHM_HMAC_SHA256)),protection)
            return ks.containsAlias(name)
        } finally {copy.fill(0)}
    }
    @Synchronized internal fun remove(id:ByteArray):Boolean {
        val ks=store();val name=alias(id)
        if(!ks.containsAlias(name))return false
        ks.deleteEntry(name)
        return !ks.containsAlias(name)
    }
}
