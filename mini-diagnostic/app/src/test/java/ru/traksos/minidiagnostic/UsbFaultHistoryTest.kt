package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class UsbFaultHistoryTest {
    private val request="*608_84_3D_F2_18_02_FF_FF"
    private val detail="*608_83_3D_F2_17_6C_1E"
    private val response="*87 1 108 30 101 0 15 12 44 11 42"
    @Test fun listAndDetails() {
        val h=UsbFaultHistory()
        h.pair("1/5",request,"*88 2 108 30 101 104 32 37",1)
        h.pair("1/5",detail,response,3)
        h.pair("1/5",request,"*88 1 108 30 229",5)
        assertTrue(h.rows()[0].contains("эхо и состояние совпали"))
        assertTrue(h.rows()[1].contains("Только в предыдущем · 6820"))
        assertTrue(h.rows()[1].contains("Изменилось состояние · 6C1E"))
    }
    @Test fun wrongDeviceAndTruncation() {
        val h=UsbFaultHistory()
        h.pair("1/5",request,"*88 1 108 30 101",1)
        h.pair("1/6",detail,response,3)
        h.pair("1/5",request,"*88 1",5)
        h.pair("1/5",detail,response,7)
        assertTrue(h.rows().first().contains("нет пары"))
        assertFalse(h.rows().any { "0 кодов" in it })
    }
    @Test fun statusDoesNotEraseList() {
        val t=UsbSessionTrace()
        t.line("1/5",true,"*608_80_40_F2_04_18_02_FF_FF",1,1)
        t.line("1/5",false,"*88 1 3 13 229",2,2)
        t.line("1/5",true,"*608_08_80_40_F2_03_17_03_0D",3,3)
        t.line("1/5",false,"*255",4,4)
        t.line("1/5",false,"*!",5,5)
        val r=t.faults.rows().single()
        assertTrue("030D" in r && "подробности не подтверждены" in r)
        assertTrue(t.rows().last().contains("*255 → *!"))
    }

    @Test fun compareOnlyConfirmedWithinDevice() {
        val h=UsbFaultHistory()
        h.pair("1/5",request,"*88 1 108 30 101",1)
        h.pair("1/5",detail,response,3)
        fun second(device:String,echo:Int,frame:Int) {
            h.pair(device,"*608_80_91_F2_04_18_02_FF_FF","*88 1 108 30 37",frame)
            h.pair(device,"*608_80_91_F2_03_17_6C_1E","*87 1 108 30 $echo 239 15 12 40 10 30",frame+2)
        }
        second("1/6",37,5)
        second("1/5",101,9)
        assertFalse(h.rows().any { "одинаковые байты" in it })
        second("1/5",37,13)
        val row=h.rows().single { "одинаковые байты 6C1E" in it }
        assertTrue("3D · состояние 65 (TX 1 → 3)" in row)
        assertTrue("91 · состояние 25 (TX 13 → 15)" in row)
    }
}
