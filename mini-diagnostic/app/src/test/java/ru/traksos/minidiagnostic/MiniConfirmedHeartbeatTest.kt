package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniConfirmedHeartbeatTest {
    private val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
    private val id=ByteArray(16){it.toByte()}
    private val phone=ByteArray(32){(it+32).toByte()}
    private val adapter=ByteArray(32){(it+64).toByte()}
    private fun tag(role:MiniAdapterAuth.Role,p:ByteArray=phone)=MiniAdapterAuth.proof(key,role,id,p,adapter)
    private fun pending(p:ByteArray=phone)=MiniPhoneAuthAttempt(id,key,0,p)
        .prepareConfirmation(1,id,adapter,tag(MiniAdapterAuth.Role.ADAPTER,p))!!
    @Test fun onlyConfirmedHandshakeCanOpenHeartbeat(){
        val k=tag(MiniAdapterAuth.Role.SESSION_KEY)
        assertEquals("ae2f8be655dd12e0cdb40e558b36b322ae8612475d8232c2acc843b6962dfd74",
            k.joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)})
        val p=pending()
        val session=p.openHeartbeat(2,tag(MiniAdapterAuth.Role.CONFIRM))!!
        assertNull(p.openHeartbeat(3,tag(MiniAdapterAuth.Role.CONFIRM)))
        val peer=MiniHeartbeatSession(k,false,2)
        assertTrue(peer.accept(3,session.next(3)!!))
        assertTrue(session.accept(4,peer.next(4)!!))
        assertNull(session.next(2004))
    }
    @Test fun incorrectExpiredOrReplayedConfirmationFails(){
        assertNull(pending().openHeartbeat(2,tag(MiniAdapterAuth.Role.PHONE)))
        assertNull(pending().openHeartbeat(10000,tag(MiniAdapterAuth.Role.CONFIRM)))
        assertNull(pending().openHeartbeat(0,tag(MiniAdapterAuth.Role.CONFIRM)))
        val nextPhone=phone.copyOf().also{it[0]=0}
        assertNull(pending(nextPhone).openHeartbeat(2,tag(MiniAdapterAuth.Role.CONFIRM)))
        val oldFrame=MiniHeartbeatSession(tag(MiniAdapterAuth.Role.SESSION_KEY),false,2).next(3)!!
        val fresh=pending(nextPhone).openHeartbeat(2,tag(MiniAdapterAuth.Role.CONFIRM,nextPhone))!!
        assertFalse(fresh.accept(3,oldFrame))
    }
}
