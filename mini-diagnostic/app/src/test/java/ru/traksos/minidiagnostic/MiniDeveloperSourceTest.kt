package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDeveloperSourceTest {
    private fun parse(vararg fields:Pair<String,Any?>)=MiniDeveloperSource.parseFields(mapOf(*fields)::get)
    @Test fun publicFieldsAndEmptyResponse(){
        val info=parse("brand" to "TrakSOS","entity" to "Operator","inn" to "123","email" to "help@example.org")
        assertEquals("Operator",info.entity)
        assertEquals("123",info.inn)
        assertEquals("",info.address)
        assertTrue(info.isPublished())
        assertFalse(parse("brand" to "TrakSOS").isPublished())
    }
    @Test fun invalidBrandAndFieldRejected(){
        assertTrue(runCatching{parse("brand" to "Other")}.exceptionOrNull() is IllegalArgumentException)
        assertTrue(runCatching{parse("brand" to "TrakSOS","inn" to 123)}.exceptionOrNull() is IllegalArgumentException)
        assertTrue(runCatching{parse("brand" to "TrakSOS","entity" to "a".repeat(501))}.exceptionOrNull() is IllegalArgumentException)
    }
    @Test fun originMustBeHttps(){
        assertEquals("https://example.org",MiniDeveloperSource.base("https://example.org/"))
        listOf("http://example.org","https://user@example.org","https://example.org/path","https://example.org?x=1").forEach{
            assertTrue(runCatching{MiniDeveloperSource.base(it)}.isFailure)
        }
    }
}
