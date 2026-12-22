package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KnorrReadTest {
    private val end="*225 255 255 255 255 255 255"
    private val first="*225 254 198 12 143 0 255 225 1 198 12 2 1 255"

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
}
