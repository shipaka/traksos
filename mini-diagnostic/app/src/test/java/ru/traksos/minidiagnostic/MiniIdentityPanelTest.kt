package ru.traksos.minidiagnostic

import org.junit.Test

class MiniIdentityPanelTest {
    private fun obd(raw:String)=MiniIdentityPanelData.parse(0,"","",raw)
    @Test fun recorded(){
        check("04 CALID" in obd("*01 49 00 50 00 00 00"))
        check("счётчик ЭБУ 9" in obd("*01 41 01 89 06 01 01"))
        check("800.25" in obd("*01 41 0C 0C 81"))
        check("U0001" in obd("*01 43 02 06 50 C0 01"))
        check("P0650" !in obd("*01 43 02 06 50"))
        check("неизвестно" in obd("*FF"))
        check("DCU" in obd("*01 49 04 01 39 38 32 37 36 36 32 32 00 00 00 00 00 00 00 00"))
        check("DCU" !in obd("*01 49 04 02 39 38 32 37 36 36 32 32 00 00 00 00 00 00 00 00"))
        check("ABC" !in obd("*01 49 02 01 41 42 43"))
    }
    @Test fun sameSession(){
        val bytes=IntArray(119)
        bytes[0]=90;bytes[1]=128
        "ACC ACC1".forEachIndexed{i,c->bytes[95+i]=c.code}
        val opening="*66A_1_250_18DA19FA_18DAFA19_000_0"
        val reply="*"+bytes.joinToString(" ")
        check(MiniIdentityPanelData.scania("19",opening,reply)=="ACC1")
        check(MiniIdentityPanelData.scania("17",opening,reply)==null)
        check(MiniIdentityPanelData.scania("19",null,reply)==null)
        check(MiniIdentityPanelData.scania("19",opening,"*255")==null)
    }
    @Test fun network(){
        val x=MiniIdentityPanelData.parse(1,"0","65259","41 2A 42 2A 53 45 43 2A 44 2A")
        check("Марка · A" in x && "SEC" !in x)
        check("блок 136" in MiniIdentityPanelData.parse(2,"144","","F3 06 88 41 2A 42 2A 43"))
    }
    @Test fun profileAndStatuses(){
        val stored="*01 43 09 19 50 19 51 19 56 19 57 20 4D 20 63 20 3F 06 50 C0 01"
        val pending="*01 47 06 D1 40 20 4D 20 63 20 3F 06 50 C0 01"
        val pair=stored+"\r\n"+pending
        fun mb(s:String)=MiniIdentityPanelData.parse(0,"","",s,"Mercedes-Benz")
        val report=mb(pair)
        check("Разных кодов · 10" in report && "нет подтверждённой" !in report)
        check("P1950 · Сохранённые · Зарегистрирован пустой бак" in report)
        check("U1140 · Ожидающие подтверждения · Нет связи" in report)
        check("P0650 · Сохранённые, Ожидающие подтверждения" in report)
        check("Зарегистрирован пустой бак" !in obd(pair))
        check("Конкретный узел" !in MiniIdentityPanelData.parse(0,"","",pair,"MAN"))
        check("Постоянные" in mb(pair+"\n*01 4a 01 06 50"))
        for(bad in listOf(stored,"*FF","*01 47 01 06","*01 47 01 00 00"))
            check("P1950" !in mb(stored+"\n"+bad))
    }
}
