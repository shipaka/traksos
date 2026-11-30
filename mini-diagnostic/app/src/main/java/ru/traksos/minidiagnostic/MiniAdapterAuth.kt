package ru.traksos.minidiagnostic

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.SecretKey

// Reference protocol only: NOT connected to BLE, adapter policy or physical outputs.
// Unique, randomly provisioned per-device HMAC key; never derive from name or MAC.
object MiniAdapterAuth {
    const val ID_SIZE=16
    const val NONCE_SIZE=32
    const val TAG_SIZE=32
    const val TIMEOUT_MS=10000L
    private val domain="TRAKSOS-MINI-AUTH-V1\u0000".toByteArray(Charsets.US_ASCII)
    enum class Role(val wire:Byte){ ADAPTER(1), PHONE(2), CONFIRM(3), SESSION_KEY(4) }
    fun nonce():ByteArray=ByteArray(NONCE_SIZE).also{SecureRandom().nextBytes(it)}
    fun proof(key:SecretKey,role:Role,id:ByteArray,phoneNonce:ByteArray,adapterNonce:ByteArray):ByteArray {
        require(id.size==ID_SIZE && phoneNonce.size==NONCE_SIZE && adapterNonce.size==NONCE_SIZE)
        require(key.algorithm.equals("HmacSHA256",ignoreCase=true))
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(key)
        mac.update(domain)
        mac.update(role.wire)
        mac.update(id)
        mac.update(phoneNonce)
        mac.update(adapterNonce)
        return mac.doFinal()
    }
    fun matches(expected:ByteArray,received:ByteArray):Boolean =
        expected.size==TAG_SIZE && received.size==TAG_SIZE && MessageDigest.isEqual(expected,received)
}

// Single-use verifier. Accept only the enrolled identity, a fresh challenge, and
// an adapter-role proof. Success returns a phone-role proof, NOT a live session.
class MiniPhoneAuthAttempt(id:ByteArray,private val key:SecretKey,
    private val started:Long,challenge:ByteArray=MiniAdapterAuth.nonce()) {
    private val deviceId=id.copyOf()
    private val phoneNonce=challenge.copyOf()
    private var consumed=false
    init {
        require(deviceId.size==MiniAdapterAuth.ID_SIZE && phoneNonce.size==MiniAdapterAuth.NONCE_SIZE && started>=0)
    }
    fun challenge():ByteArray=phoneNonce.copyOf()
    @Synchronized fun cancel(){consumed=true;phoneNonce.fill(0)}
    @Synchronized fun finish(now:Long,claimedId:ByteArray,adapterNonce:ByteArray,adapterProof:ByteArray):ByteArray? =
        prepareConfirmation(now,claimedId,adapterNonce,adapterProof)?.let { pending ->
            try { pending.phoneProof() } finally { pending.cancel() }
        }
    @Synchronized fun prepareConfirmation(now:Long,claimedId:ByteArray,adapterNonce:ByteArray,adapterProof:ByteArray):MiniPhoneAuthConfirmation? {
        if(consumed)return null
        consumed=true
        try {
            if(now<started || now-started>=MiniAdapterAuth.TIMEOUT_MS ||
                !MessageDigest.isEqual(deviceId,claimedId) ||
                adapterNonce.size!=MiniAdapterAuth.NONCE_SIZE ||
                adapterProof.size!=MiniAdapterAuth.TAG_SIZE)return null
            val expected=MiniAdapterAuth.proof(key,MiniAdapterAuth.Role.ADAPTER,deviceId,phoneNonce,adapterNonce)
            if(!MiniAdapterAuth.matches(expected,adapterProof))return null
            val proof=MiniAdapterAuth.proof(key,MiniAdapterAuth.Role.PHONE,deviceId,phoneNonce,adapterNonce)
            val confirmation=MiniAdapterAuth.proof(key,MiniAdapterAuth.Role.CONFIRM,deviceId,phoneNonce,adapterNonce)
            val sessionKey=MiniAdapterAuth.proof(key,MiniAdapterAuth.Role.SESSION_KEY,deviceId,phoneNonce,adapterNonce)
            try { return MiniPhoneAuthConfirmation(proof,confirmation,sessionKey,started,now) }
            finally {sessionKey.fill(0)}
        } catch(_:java.security.GeneralSecurityException){return null}
        finally{phoneNonce.fill(0)}
    }
}

// A valid confirmation only proves completion of this transcript.
// It can create only an offline heartbeat session, never live authorization.
class MiniPhoneAuthConfirmation internal constructor(proof:ByteArray,expected:ByteArray,key:ByteArray,
    private val started:Long,private val prepared:Long) {
    private val sessionKey=key.copyOf()
    private val outgoing=proof.copyOf()
    private val expectedTag=expected.copyOf()
    private var consumed=false
    @Synchronized fun phoneProof():ByteArray=if(consumed)byteArrayOf() else outgoing.copyOf()
    @Synchronized fun verify(now:Long,received:ByteArray):Boolean {
        if(consumed)return false
        val valid=validConfirmation(now,received)
        cancel()
        return valid
    }
    private fun validConfirmation(now:Long,received:ByteArray)=
        !consumed && now>=prepared && now-started<MiniAdapterAuth.TIMEOUT_MS && MiniAdapterAuth.matches(expectedTag,received)
    @Synchronized internal fun openHeartbeat(now:Long,received:ByteArray):MiniHeartbeatSession? {
        try {
            return if(validConfirmation(now,received))MiniHeartbeatSession(sessionKey,true,now) else null
        }finally{cancel()}
    }
    @Synchronized fun cancel(){consumed=true;outgoing.fill(0);expectedTag.fill(0);sessionKey.fill(0)}
}
