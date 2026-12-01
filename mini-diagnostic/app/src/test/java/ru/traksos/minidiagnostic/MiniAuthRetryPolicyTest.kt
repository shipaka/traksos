package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAuthRetryPolicyTest {
    @Test fun onlyOnePreAuthRetry(){
        val p=MiniAuthRetryPolicy()
        assertTrue(p.allowRetry())
        assertFalse(p.allowRetry())
        val a=MiniAuthRetryPolicy();a.authStarted();assertFalse(a.allowRetry())
        val b=MiniAuthRetryPolicy();b.cancel();assertFalse(b.allowRetry())
        assertTrue(MiniAuthRetryPolicy().allowRetry())
    }
    @Test fun onlyValidLocalBindingAliases(){
        val prefix="traksos.mini.adapter.v1."
        val id="0102030405060708090a0b0c0d0e0f10"
        val id2="1102030405060708090a0b0c0d0e0f10"
        assertEquals(listOf(id,id2),MiniAdapterKeyStore.bindingIds(listOf(prefix+id2,prefix+id,prefix+id,"unrelated",prefix+"0".repeat(32),prefix+"bad")))
    }
}
