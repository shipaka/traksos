package ru.traksos.minidiagnostic

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class MiniDeveloperSourceTest {
    @Test fun publicFieldsAndEmptyResponse(){
        val info=MiniDeveloperSource.parse(JSONObject().put("brand","TrakSOS").put("entity","Operator").put("inn","123").put("email","help@example.org"))
        assertEquals("Operator",info.entity)
        assertEquals("123",info.inn)
        assertEquals("",info.address)
        assertTrue(info.isPublished())
        assertFalse(MiniDeveloperSource.parse(JSONObject().put("brand","TrakSOS")).isPublished())
    }
    @Test fun invalidBrandAndFieldRejected(){
        assertTrue(runCatching{MiniDeveloperSource.parse(JSONObject().put("brand","Other"))}.isFailure)
        assertTrue(runCatching{MiniDeveloperSource.parse(JSONObject().put("brand","TrakSOS").put("inn",123))}.isFailure)
    }
    @Test fun originMustBeHttps(){
        assertEquals("https://example.org",MiniDeveloperSource.base("https://example.org/"))
        listOf("http://example.org","https://user@example.org","https://example.org/path","https://example.org?x=1").forEach{
            assertTrue(runCatching{MiniDeveloperSource.base(it)}.isFailure)
        }
    }
}
