package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KnorrReadTest {
    private val end="*225 255 255 255 255 255 255"
    private val first="*225 254 198 12 143 0 255 225 1 198 12 2 1 255"

    @Test fun variantIsOnlyACandidate(){
        assertTrue(KnorrRead.candidate("*98 0 0 9 2 17 10"))
        assertTrue(KnorrRead.candidate("*98 0 0 9 2 18 11"))
        for(bad in listOf("*98 0 0 9 3 17 10","*98 0 0 9 2 17","*98 0 0 9 2 18 9 10",
            "*98 0 0 9 2 255 255","*98 0 0 9 2 0 0","*127 34 31","*!"))
            assertFalse(KnorrRead.candidate(bad))
    }

    @Test fun listStopsAtMarkerAndChecksIndex(){
        val values=mutableListOf<Int>()
        val replies=listOf(first,end).iterator()
        assertEquals("COMPLETE",KnorrRead.list({replies.next()},values))
        assertEquals(listOf(143),values)
        values.clear()
        assertEquals("UNKNOWN_FORMAT",KnorrRead.list({first},values))
        assertEquals(listOf(143),values)
    }
    @Test fun emptyIsDistinctFromRefusal(){
        assertEquals("EMPTY_MARKER",KnorrRead.list({end},mutableListOf()))
        assertEquals("ACCESS_DENIED",KnorrRead.list({"*127 161 51"},mutableListOf()))
        assertEquals("REFUSED",KnorrRead.list({"*!"},mutableListOf()))
        assertEquals("UNKNOWN_FORMAT",KnorrRead.list({"*225 254"},mutableListOf()))
    }
    @Test fun unknownAdapterDoesNotOpenAnySession(){
        val commands=mutableListOf<String>()
        val state=KnorrRead.read({ cmd->
            commands.add(cmd)
            if(cmd=="*203")"*0 2391" else "*UNKNOWN"
        },mutableListOf())
        assertEquals("ADAPTER",state)
        assertEquals(listOf("*203","*20A"),commands)
    }

    @Test fun serialMustBeStableButNeedNotMatchTheRecording(){
        for(second in listOf("*987654","*0 987654","*123456","*!","*255","*0")){
            val serials=listOf("*987654",second).iterator()
            val state=KnorrRead.read({cmd->when(cmd){
                "*203" -> "*0 2498"
                "*20A" -> "*CDP+"
                "*200" -> serials.next()
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                "*66C_6E_125_0_4F0_4F1" -> "*!"
                else -> error(cmd)
            }},mutableListOf())
            assertEquals(if(second.endsWith("987654"))"SETUP_UNCONFIRMED" else "ADAPTER",state)
        }
    }
}
