package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniAdapterAuthTest {
    private val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
    private val id=ByteArray(16){it.toByte()}
    private val phone=ByteArray(32){(it+32).toByte()}
    private val adapter=ByteArray(32){(it+64).toByte()}
    private fun hex(bytes:ByteArray)=bytes.joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)}
    private fun proof(role:MiniAdapterAuth.Role=MiniAdapterAuth.Role.ADAPTER)=MiniAdapterAuth.proof(key,role,id,phone,adapter)
    private fun attempt()=MiniPhoneAuthAttempt(id,key,100,phone)
    @Test fun crossPlatformKnownVectorAndRoleSeparation(){
        assertEquals("ef731711ebf50a4914def2fcd3701872d1d09248be5f2fa9b8201f894b99f440",hex(proof()))
        assertEquals("e0d6c9ab6f4a0f052e7f60f44e4b29e1bb431ec588765ed029d96e130ef7ec69",hex(proof(MiniAdapterAuth.Role.PHONE)))
        val a=attempt()
        assertArrayEquals(proof(MiniAdapterAuth.Role.PHONE),a.finish(101,id,adapter,proof()))
        assertNull(a.finish(102,id,adapter,proof()))
    }
    @Test fun invalidProofWrongIdAndReplayFailClosed(){
        val altered=proof().also{it[0]=(it[0].toInt() xor 1).toByte()}
        val a=attempt()
        assertNull(a.finish(101,id,adapter,altered))
        assertNull(a.finish(102,id,adapter,proof()))
        assertNull(attempt().finish(101,ByteArray(16),adapter,proof()))
        assertNull(attempt().finish(101,id,adapter,proof(MiniAdapterAuth.Role.PHONE)))
        assertNull(MiniPhoneAuthAttempt(id,key,100,ByteArray(32)).finish(101,id,adapter,proof()))
    }
    @Test fun timeoutCancellationAndClockRollback(){
        assertNull(attempt().finish(10100,id,adapter,proof()))
        assertNull(attempt().finish(99,id,adapter,proof()))
        val a=attempt();a.cancel();assertNull(a.finish(101,id,adapter,proof()))
        assertNull(attempt().finish(101,id,adapter.copyOf(31),proof()))
        assertFalse(MiniAdapterAuth.matches(ByteArray(31),ByteArray(31)))
    }
}
