package ru.traksos.minidiagnostic

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

// Offline authenticated heartbeat reference. No arbitrary payload, ECU commands,
// BLE transport, or live authorization. Key must belong to a fresh confirmed session.
internal class MiniHeartbeatSession(key:ByteArray,private val phoneSide:Boolean,private val started:Long) {
    companion object {
        const val FRAME_SIZE=39
        const val IDLE_MS=2000L
        const val MAX_MS=60000L
        private val DOMAIN="TRAKSOS-MINI-HEARTBEAT-V1\u0000".toByteArray(Charsets.US_ASCII)
    }
    private val secret=key.copyOf()
    private var active=true
    private var lastRx=started
    private var lastClock=started
    private val captures=MiniCaptureVerifier(key)
    private var sent=0L
    private var received=0L
    init { require(key.size==32 && started>=0) }
    @Synchronized fun close(){active=false;secret.fill(0);captures.close()}
    @Synchronized fun tick(now:Long):Boolean {
        if(!active)return false
        if(now<lastClock || now-started>=MAX_MS || now-lastRx>=IDLE_MS){close();return false}
        lastClock=now
        return true
    }
    private fun header(direction:Int,seq:Long)=byteArrayOf(1,direction.toByte(),1,
        (seq ushr 24).toByte(),(seq ushr 16).toByte(),(seq ushr 8).toByte(),seq.toByte())
    private fun tag(header:ByteArray):ByteArray {
        val mac=Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret,"HmacSHA256"))
        mac.update(DOMAIN)
        return mac.doFinal(header)
    }
    @Synchronized fun acceptCapture(now:Long,kind:MiniCaptureKind,packet:ByteArray):Boolean {
        if(!tick(now))return false
        if(!captures.accept(kind,packet)){close();return false}
        // Captures do not renew the heartbeat lease.
        return true
    }
    // Separate final passive export. Never accepted by the synthetic capture path.
    // Terminal on success or failure; no further heartbeat or packet can be used.
    @Synchronized fun acceptPassive(now:Long,expected:MiniPassivePath,packet:ByteArray):MiniPassiveWindow?{
        if(!phoneSide||received==0L||!tick(now)){close();return null}
        return try{MiniPassiveAuthenticated.verify(secret,expected,packet)}finally{close()}
    }
    // Final download only: transfer the verification key to a bounded one-use
    // receiver and revoke heartbeat immediately. No capture or command authority.
    @Synchronized fun beginPassiveTransfer(now:Long,expected:MiniPassivePath):MiniPassivePageReceiver?{
        if(!phoneSide||received==0L||!tick(now)){close();return null}
        return MiniPassivePageReceiver(secret,expected,now).also{close()}
    }
    @Synchronized fun next(now:Long):ByteArray? {
        if(!tick(now))return null
        if(sent>=0xffffffffL){close();return null}
        val h=header(if(phoneSide)1 else 2,sent+1)
        return try { val frame=h+tag(h);sent++;frame }
        catch(_:java.security.GeneralSecurityException){close();null}
    }
    @Synchronized fun accept(now:Long,frame:ByteArray):Boolean {
        if(!tick(now))return false
        if(frame.size!=FRAME_SIZE||received>=0xffffffffL){close();return false}
        val h=header(if(phoneSide)2 else 1,received+1)
        return try {
            if(!frame.copyOfRange(0,7).contentEquals(h) ||
                !MiniAdapterAuth.matches(tag(h),frame.copyOfRange(7,FRAME_SIZE))){close();false}
            else {received++;lastRx=now;true}
        }catch(_:java.security.GeneralSecurityException){close();false}
    }
}
