package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class RecordedClearIntervalsTest {
    private val request="*608_80_91_F2_04_18_02_FF_FF"
    private val marker="*608_80_91_F2_03_14_FF_FF"
    @Test fun recordedOnly(){
        val t=UsbSessionTrace()
        fun pair(cmd:String,r:String,n:Int) {
            t.line("1/5",true,cmd,n,n.toLong())
            t.line("1/5",false,r,n+1,n+1L)
        }
        pair(request,"*88 1 104 30 229",1)
        pair(marker,"*84 255 255",3)
        pair(request,"*88 0",5)
        val row=t.faults.rows().single { "запрос очистки" in it }
        assertTrue("установлен · повторились 0 из 1" in row)
        assertTrue("1 → 0" in row && "ответ 54" in row)
    }
    @Test fun a1AndDeviceIsolation(){
        val h=RecordedClearIntervals()
        val a="*609_115_3_87_02_F2_A1_FF_FF_FF_FF_FF_FF"
        val c="*608_87_02_F2_14_FF_FF_FF_FF_FF_FF"
        h.received("A",a,"*12 225 5 8 66 0 255 40 41 1 1 255",1,2)
        h.sent("A",c,3)
        h.received("A",c,"*84 255 255",3,4)
        h.received("B",a,"*2 225",5,6)
        assertTrue("Нет сопоставимой" in h.rows().single())
        h.received("A",a,"*2 225",7,8)
        assertFalse("0x40" in h.rows().single())
        assertTrue("2 → 0" in h.rows().single())
        assertFalse("ответ 54" in h.rows().single())
    }
}
