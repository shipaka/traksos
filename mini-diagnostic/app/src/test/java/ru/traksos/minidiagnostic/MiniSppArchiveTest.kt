package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSppArchiveTest {
    private val header="TRAKSOS AUTOCOM JOURNAL v1\nRaw adapter observations; not verified ECU diagnostics.\n"
    private fun start(n:Int=1, connected:Boolean=true)="--- SESSION 11111111-2222-3333-4444-"+n.toString().padStart(12,'0')+".log ---\nSTART UTC_EPOCH_MS=123 MODE=j1939pilot\n"+if (connected) "0 EVENT SPP_CONNECTED\n" else ""
    private val start=start()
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
        val r=read(start+id.substringBefore("2 EVENT")+packet+end+start(2)+id+end+start(3)+packet+end)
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
            start(2)+tx("*65B_6E_250")+rx("*!\r")+end)
        assertTrue(r.statuses.any { "25,40 В" in it })
        assertTrue(r.sessions.any { "отказ *!" in it && "SPP №2" in it })
        assertEquals(0,r.answers)
    }
    @Test fun connectionIsNotAParameterResponse() {
        val r=read(start+end+start(2)+tx("*20A")+rx("*CD")+rx("P+\r")+end+
            start(3)+tx("*201")+rx("*3201\r")+end)
        assertTrue("Подключение SPP · 3 · из них без обмена · 1" in r.source)
        assertTrue("CDP+ · 1 · с ответом 3201 · 1" in r.source)
        assertEquals(0,r.answers)
        assertTrue("журнал пуст" in read("").source)
    }

    @Test fun uniqueAcrossRepeatedCompleteExports() {
        val session=start+id+rx("*97 3 57 50 13 245 1\r")+end
        val link=start(2)+end
        val r=read(session+link+"\n"+header.replace("\n","\r\n")+
            session.replace("\n","\r\n")+link)
        assertEquals(1,r.answers)
        assertEquals(1,r.rows.size)
        assertTrue("принято сеансов 1 · пропущено 3 из 4 · повторы UUID 2" in r.source)
        assertTrue("Подключение SPP · 2 · из них без обмена · 1" in r.source)
    }
    private fun rejects(body:String) {
        try {
            read(body)
            fail("Expected entire import to be rejected")
        } catch (_:IllegalArgumentException) { }
    }
    @Test fun conflictingUuidRejectsWholeImport() {
        val session=start+id+rx("*97 3 57 50 13 245 1\r")+end
        rejects(session+header+session.replace("10 END DONE","10 END FAILED"))
        rejects(session+header+session.removeSuffix("\n"))
        rejects(start+end+header+start.replace("MS=123","MS=124")+end)
        rejects(start+end+start.replace("11111111-2222","11111111-xxxx")+end)
    }
    @Test fun rejectsExchangeWithoutConnectedEvent() {
        val packet=id+rx("*97 3 57 50 13 245 1\r")
        val r=read(start(1,false)+packet+end+
            start(2,false)+packet+"4 EVENT SPP_CONNECTED\n"+end+
            start(3)+"0 EVENT SPP_CONNECTED\n"+packet+end+
            start(4,false)+"4 EVENT SPP_CONNECTED\n"+packet+end)
        assertEquals(0,r.answers)
        assertTrue("пропущено 4 из 4" in r.source)
        assertTrue("Подключение SPP · 0" in r.source)
    }
    @Test fun invalidUtf8StartEndAndTornRecordsDoNotLeak() {
        val packet=id+rx("*97 3 57 50 13 245 1\r")
        val r=read(start.replace("MS=123","MS=999999999999999999999999")+packet+end+
            start(2).replace("MODE=j1939pilot","MODE=bogus")+packet+end+
            start(3)+packet+"10 END bad\n"+
            start(4)+packet+end.removeSuffix("\n"))
        assertEquals(0,r.answers)
        assertTrue("пропущено 4 из 4" in r.source)
        val invalid=(header+start+packet+"4 EVENT BAD").toByteArray()+byteArrayOf(0xc3.toByte(),0x28)+
            ("\n"+end+start(2)+packet+end).toByteArray()
        val decoded=UsbParameterArchive.parse(invalid.inputStream())
        assertEquals(1,decoded.answers)
        assertTrue("пропущено 1 из 2" in decoded.source)
    }
    @Test fun manyRepeatedExportsCountSeancesNotCopies() {
        val unique=(1..36).map { start(it)+if (it<=26) end else id+rx("*97 3 57 50 13 245 1\r")+end }
        val r=read(unique.joinToString("")+header+unique.take(28).joinToString(""))
        assertEquals(10,r.answers)
        assertTrue("принято сеансов 10 · пропущено 54 из 64 · повторы UUID 28" in r.source)
        assertTrue("Подключение SPP · 36 · из них без обмена · 26" in r.source)
    }
}
