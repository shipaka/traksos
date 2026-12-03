package ru.traksos.minidiagnostic

import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

internal data class MiniRepairRelease(val version:Int,val size:Int,val sha256:String,val signature:String){
    fun message()="traksos-mini-repair-v2\n"+version+"\n"+size+"\n"+sha256+"\n"
}
internal object MiniRepairPackageProtocol {
    const val MAX=32*1024*1024
    fun valid(r:MiniRepairRelease)=r.version>0&&r.size in 1..MAX&&
        r.sha256.matches(Regex("[a-f0-9]{64}"))&&r.signature.length in 1..2048
    fun hash(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
    fun verify(r:MiniRepairRelease,bytes:ByteArray,keyBytes:ByteArray,signatureBytes:ByteArray):Boolean=runCatching{
        if(!valid(r)||bytes.size!=r.size||hash(bytes)!=r.sha256)return false
        val key=KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(keyBytes))
        val rsa=key as? java.security.interfaces.RSAPublicKey?:return false
        if(rsa.modulus.bitLength()<2048)return false
        Signature.getInstance("SHA256withRSA").run{
            initVerify(key);update(r.message().toByteArray(Charsets.UTF_8));verify(signatureBytes)
        }
    }.getOrDefault(false)
    fun accepts(current:Int,candidate:Int)=candidate>current&&candidate>0
}
