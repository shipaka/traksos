package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class MiniPhoneConfirmationTest {
    private val key=SecretKeySpec(ByteArray(32){it.toByte()},"HmacSHA256")
    private val id=ByteArray(16){it.toByte()}
    private val phone=ByteArray(32){(it+32).toByte()}
    private val adapter=ByteArray(32){(it+64).toByte()}
    private fun tag(role:MiniAdapterAuth.Role)=MiniAdapterAuth.proof(key,role,id,phone,adapter)
    private fun prepare()=MiniPhoneAuthAttempt(id,key,100,phone).prepareConfirmation(101,id,adapter,tag(MiniAdapterAuth.Role.ADAPTER))!!
    @Test fun confirmationIsDistinctAndSingleUse(){
        val ack=tag(MiniAdapterAuth.Role.CONFIRM)
        assertEquals("9c3bfb051e5e010bbe54c65fde35c56d4ca6d870e1b1377437808efd23c02e48",ack.joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)})
        val attempt=prepare()
        assertArrayEquals(tag(MiniAdapterAuth.Role.PHONE),attempt.phoneProof())
        assertTrue(attempt.verify(102,ack))
        assertFalse(attempt.verify(103,ack))
        assertTrue(attempt.phoneProof().isEmpty())
    }
    @Test fun rejectedOrExpiredConfirmationCannotRetry(){
        val a=prepare()
        assertFalse(a.verify(102,tag(MiniAdapterAuth.Role.ADAPTER)))
        assertFalse(a.verify(103,tag(MiniAdapterAuth.Role.CONFIRM)))
        assertFalse(prepare().verify(10100,tag(MiniAdapterAuth.Role.CONFIRM)))
        val b=prepare();b.cancel();assertFalse(b.verify(102,tag(MiniAdapterAuth.Role.CONFIRM)))
    }
    @Test fun keyAliasesAreDeviceScoped(){
        assertEquals("traksos.mini.adapter.v1.000102030405060708090a0b0c0d0e0f",MiniAdapterKeyStore.alias(id))
        assertNotEquals(MiniAdapterKeyStore.alias(id),MiniAdapterKeyStore.alias(ByteArray(16)))
    }
}
