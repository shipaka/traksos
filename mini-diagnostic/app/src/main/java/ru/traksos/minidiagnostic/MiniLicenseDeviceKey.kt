package ru.traksos.minidiagnostic

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec

// Separate from the adapter HMAC key. Future license activation only;
// not a bypass for the existing subscription API or ECU transport.
internal object MiniLicenseDeviceKey {
    private const val ALIAS="traksos.mini.license.device.v1"
    private val uuid=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    private val hex=Regex("[0-9a-f]{64}")
    data class Proof(val publicSpki:String,val signature:String)
    private fun store()=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
    @Synchronized fun fingerprint():String?=runCatching{
        val entry=store().getEntry(ALIAS,null) as? KeyStore.PrivateKeyEntry ?:return null
        MessageDigest.getInstance("SHA-256").digest(entry.certificate.publicKey.encoded).joinToString(""){ "%02x".format(java.util.Locale.ROOT,it.toInt() and 255) }
    }.getOrNull()
    @Synchronized fun proof(accountId:String,challengeId:String,nonce:String,purpose:String,expiresAt:Long):Proof{
        require(uuid.matches(accountId)&&uuid.matches(challengeId)&&hex.matches(nonce)&&
            purpose in setOf("ACTIVATE","RENEW","RECOVER","FIELD_REFERENCE")&&expiresAt>0)
        val ks=store()
        if(!ks.containsAlias(ALIAS)){
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore").apply{
                initialize(KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256).build())
            }.generateKeyPair()
        }
        val entry=store().getEntry(ALIAS,null) as KeyStore.PrivateKeyEntry
        val public=entry.certificate.publicKey.encoded
        val fingerprint=MessageDigest.getInstance("SHA-256").digest(public).joinToString(""){
            "%02x".format(java.util.Locale.ROOT,it.toInt() and 255)
        }
        val payload=listOf("TRAKSOS-MINI-LICENSE-V1",accountId,challengeId,nonce,purpose,expiresAt.toString(),fingerprint).joinToString("\n").toByteArray(Charsets.US_ASCII)
        val signature=Signature.getInstance("SHA256withECDSA").apply{initSign(entry.privateKey);update(payload)}.sign()
        fun b64(value:ByteArray)=Base64.encodeToString(value,Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        return Proof(b64(public),b64(signature))
    }
}
