package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLegacySessionTest {
    private val sent=mutableListOf<String>()
    private fun read(open:String="*1",close:String="*1",firmware:String="*3201",idleBefore:String="*0 2400",idleAfter:String="*0 2400",table:()->String)=
        MiniLegacySession.readEngine { cmd ->
            sent.add(cmd)
            when(cmd){
                "*203" -> if(sent.contains("*607")) idleAfter else idleBefore
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> firmware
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
        assertTrue(r.completeExchange)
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
        assertFalse(empty.completeExchange)
        assertTrue(empty.records!!.isEmpty())
    }
    @Test fun unsupportedFirmwareOrBusyAdapterNeverOpensEngine(){
        val wrong=read(firmware="*9999"){error("must not read")}
        assertEquals(MiniLegacySession.Status.ADAPTER,wrong.status)
        assertFalse(wrong.completeExchange)
        assertFalse(sent.contains(MiniLegacySession.ENGINE))
        assertFalse(sent.contains(MiniLegacySession.TABLE))
        sent.clear()
        val busy=read(idleBefore="*1"){error("must not read")}
        assertEquals(MiniLegacySession.Status.BUSY,busy.status)
        assertEquals(listOf("*203"),sent)
    }
    @Test fun emptyTableRequiresAcknowledgedCloseAndIdle(){
        val clean=read{"*194 0"}
        assertTrue(clean.completeExchange)
        assertTrue(clean.records!!.isEmpty())
        sent.clear()
        val notIdle=read(idleAfter="*1"){"*194 0"}
        assertFalse(notIdle.completeExchange)
        assertFalse(notIdle.closed)
        assertTrue(notIdle.records!!.isEmpty())
        assertEquals(1,sent.count{it==MiniLegacySession.TABLE})
        assertEquals(1,sent.count{it=="*607"})
    }
    @Test fun unknownOpeningDoesNotReadOrRetry(){
        val r=read(open="*!"){error("must not read")}
        assertEquals(MiniLegacySession.Status.OPEN,r.status)
        assertFalse(r.completeExchange)
        assertNull(r.records)
        assertEquals(1,sent.count{it==MiniLegacySession.ENGINE})
        assertFalse(sent.contains(MiniLegacySession.TABLE))
    }
}
