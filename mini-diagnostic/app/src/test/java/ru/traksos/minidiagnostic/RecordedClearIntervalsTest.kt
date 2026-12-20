package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class RecordedClearIntervalsTest {
    private val request="*608_80_91_F2_04_18_02_FF_FF"
    private val marker="*608_80_91_F2_03_14_FF_FF"
    private val open="*644_07_81_91_F2_3E"
    private val ack="*84 255 255"
    private fun pair(t:UsbSessionTrace,cmd:String,r:String,n:Int) {
        t.line("1/5",true,cmd,n,n.toLong())
        t.line("1/5",false,r,n+1,n+1L)
    }
    private fun row(t:UsbSessionTrace)=t.faults.rows().single { "запрос очистки" in it }
    @Test fun recordedOnly(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,marker,ack,5)
        pair(t,request,"*88 0",7)
        val row=row(t)
        assertTrue("установлен · повторились 0 из 1" in row)
        assertTrue("1 → 0" in row && "ответ 54" in row)
        assertTrue("Отсутствуют в следующем списке · 1: 681E" in row)
    }
    @Test fun a1AndDeviceIsolation(){
        val h=RecordedClearIntervals()
        val a="*609_115_3_87_02_F2_A1_FF_FF_FF_FF_FF_FF"
        val c="*608_87_02_F2_14_FF_FF_FF_FF_FF_FF"
        h.opened("A","02")
        h.received("A",a,"*12 225 5 8 66 0 255 40 41 1 1 255",1,2)
        h.sent("A",c,3)
        h.received("A",c,"*84 255 255 255 255 255 255",3,4)
        h.received("B",a,"*2 225",5,6)
        assertTrue("Нет сопоставимой" in h.rows().single())
        h.received("A",a,"*2 225",7,8)
        assertFalse("0x40" in h.rows().single())
        assertTrue("2 → 0" in h.rows().single())
        assertTrue("ответ 54" in h.rows().single())
        assertTrue("0508, 4041" in h.rows().single())
    }
    @Test fun reopenedSameAddressCannotReuseBefore(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,open,"*2",5)
        pair(t,marker,ack,7)
        pair(t,request,"*88 0",9)
        assertTrue("ответ 54" in row(t))
        assertTrue("Нет сопоставимой" in row(t))
        assertFalse("1 → 0" in row(t))
    }
    @Test fun resetBetweenAckAndReadCannotReuseInterval(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,marker,ack,5)
        pair(t,"*607","*1",7)
        pair(t,open,"*2",9)
        pair(t,request,"*88 0",11)
        assertTrue("Нет сопоставимой" in row(t))
    }
    @Test fun fragmentWithoutOpeningNeverProvesClearOutcome(){
        val t=UsbSessionTrace()
        pair(t,request,"*88 1 104 30 229",1)
        pair(t,marker,ack,3)
        pair(t,request,"*88 0",5)
        assertTrue("Открытие ЭБУ в этой записи не подтверждено" in row(t))
        assertTrue("ответ 54" in row(t) && "Нет сопоставимой" in row(t))
    }
    @Test fun negativeClearDoesNotClaimOutcome(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,marker,"*!",5)
        pair(t,request,"*88 0",7)
        assertTrue("отказ адаптера" in row(t) && "Нет сопоставимой" in row(t))
    }
    @Test fun firstFailedAfterReadIsNotSilentlyReplaced(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,marker,ack,5)
        pair(t,request,"*!",7)
        pair(t,request,"*88 0",9)
        assertTrue("Нет сопоставимой" in row(t))
    }
    @Test fun overlapInvalidatesSameOpeningEvidence(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        t.line("1/5",true,marker,5,5)
        t.line("1/5",true,request,6,6)
        t.line("1/5",false,ack,7,7)
        t.line("1/5",false,"*88 0",8,8)
        pair(t,request,"*88 0",9)
        assertTrue("Нет сопоставимой" in row(t))
    }
    @Test fun otherTargetInvalidatesOldRoute(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 1 104 30 229",3)
        pair(t,"*608_84_BA_F2_18_02_FF_FF","*88 0",5)
        pair(t,marker,ack,7)
        pair(t,request,"*88 0",9)
        assertTrue("Нет сопоставимой" in row(t))
    }
    @Test fun equalCountsCanHaveDifferentCodesAndStates(){
        val t=UsbSessionTrace()
        pair(t,open,"*2",1)
        pair(t,request,"*88 2 104 30 229 108 30 37",3)
        pair(t,marker,ack,5)
        pair(t,request,"*88 2 104 30 165 123 30 37",7)
        assertTrue("2 → 2" in row(t))
        assertTrue("Отсутствуют в следующем списке · 1: 6C1E" in row(t))
        assertTrue("Появились в следующем списке · 1: 7B1E" in row(t))
        assertTrue("Изменились дополнительные байты · 1: 681E" in row(t))
    }
}
