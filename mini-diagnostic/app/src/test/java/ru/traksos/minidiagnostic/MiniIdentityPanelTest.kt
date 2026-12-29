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
}