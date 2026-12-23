package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLegacySessionTest {
    private val sent=mutableListOf<String>()
    private fun read(open:String="*1",close:String="*1",table:()->String)=
        MiniLegacySession.readEngine { cmd ->
            sent.add(cmd)
            when(cmd){
                "*203" -> "*0 2400"
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                "*66F_80" -> open
                "*608_00_C2" -> table()
                "*607" -> close
                else -> throw AssertionError(cmd)
            }
        }
    @Test fun readsOneTableAndChecksIdle(){
        val r=read{"*194 3 12 179 7 "}
        assertTrue(r.closed)
        assertEquals(7,r.records!!.single().occurrence)
        assertEquals(listOf("*66F_80","*608_00_C2","*607","*203"),sent.takeLast(4))
    }
    @Test fun noRetryOrBypassOnCableRefusal(){
        assertEquals(MiniLegacySession.Status.CABLE,read("*Wrong cable!"){error("read")}.status)
        assertEquals("*66F_80",sent.last())
    }
    @Test fun missingResponseIsNotAnEmptyTable(){
        val r=read{throw java.io.IOException()}
        assertNull(r.records)
        assertTrue(r.closed)
        assertEquals(1,sent.count{it=="*608_00_C2"})
        assertEquals(MiniLegacySession.Status.NO_TABLE,read{"*255"}.status)
        assertEquals(MiniLegacySession.Status.BAD_TABLE,read{"*194 2 3"}.status)
        val empty=read(close="*!"){"*194 0"}
        assertFalse(empty.closed)
        assertTrue(empty.records!!.isEmpty())
    }
}
