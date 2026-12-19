package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSppArchiveTest {
    private val header="TRAKSOS AUTOCOM JOURNAL v1\nRaw adapter observations; not verified ECU diagnostics.\n"
    private val start="--- SESSION 11111111-2222-3333-4444-555555555555.log ---\nSTART UTC_EPOCH_MS=123 MODE=j1939pilot\n"
    private fun hex(s:String)=s.toByteArray().joinToString(" ") { it.toInt().toString(16).padStart(2,'0') }
    private fun tx(s:String)="1 TX_ATTEMPT "+hex(s+"\r")+"\n2 EVENT TX_OK\n"
    private fun rx(s:String)="3 RX "+hex(s)+"\n"
    private val end="10 END DONE\n"
    private fun read(body:String)=UsbParameterArchive.parse((header+body).byteInputStream())
    private val id=tx("*608_87_A8_F2_21_03_FF_FF_FF_FF_FF")
    @Test fun splitResponsesAndIdentity() {
        val r=read(start+id+rx("*97 3 57 ")+rx("50 13 245 1\r")+end)
        assertEquals(1,r.answers)
        assertTrue("SPP №1" in r.rows.single())
        assertTrue("501" in r.rows.single())
        assertFalse("USB SPP" in r.rows.single())
    }
    @Test fun noUnconfirmedOrCrossSessionPairs() {
        val packet=rx("*97 3 57 50 13 245 1\r")
        val r=read(start+id.substringBefore("2 EVENT")+packet+end+start+id+end+start+packet+end)
        assertEquals(0,r.answers)
        assertEquals(1,r.rejected)
        assertTrue("пропущено 2" in r.source)
    }
    @Test fun incompleteSessionCannotLeak() {
        val r=read(start+id+rx("*97 3 57 50 13 245 1\r"))
        assertTrue(r.rows.isEmpty())
        assertTrue("пропущено 1" in r.source)
    }
    @Test fun stagesAndSupplyAreIndependentOfParameters() {
        val r=read(start+tx("*203")+rx("*1 2540\r")+end+
            start+tx("*65B_6E_250")+rx("*!\r")+end)
        assertTrue(r.statuses.any { "25,40 В" in it })
        assertTrue(r.sessions.any { "отказ *!" in it && "SPP №2" in it })
        assertEquals(0,r.answers)
    }
    @Test fun connectionIsNotAParameterResponse() {
        val link=start+"0 EVENT SPP_CONNECTED\n"
        val r=read(link+end+link+tx("*20A")+rx("*CD")+rx("P+\r")+end+
            start+tx("*201")+rx("*3201\r")+end)
        assertTrue("Подключение SPP · 2 · из них без обмена · 1" in r.source)
        assertTrue("CDP+ · 1 · с ответом 3201 · 1" in r.source)
        assertEquals(0,r.answers)
        assertTrue("журнал пуст" in read("").source)
    }
}
