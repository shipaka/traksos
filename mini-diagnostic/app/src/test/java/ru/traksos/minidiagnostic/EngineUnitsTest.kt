package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class EngineUnitsTest {
    @Test fun snapshot(){
        val p=ExtraSnapshot.ENGINE
        val frames=listOf("FF 7D 87 40 1F FF FF FF","78 50 60 2D FF FF FF FF",
            "64 FF 7D 64 FF FF 32 C8","FF 4B 50 FF FF 60 2D FF","FF FF 30 02 08 02 E0 01")
        val commands=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            val cmd=String(b).trim()
            commands.add(cmd)
            when(cmd){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                else->"00 "+frames[p.keys.indexOfFirst{p.request(it)==cmd}]
            }
        },activeDm1Only=true,includeParameters=true,extra=p)
        assertNull(r.failure)
        assertTrue(r.closeConfirmed)
        assertEquals(9,commands.size)
        assertEquals(17,r.additional.size)
        val output=r.additional.joinToString()
        for(value in listOf("1000 об/мин","80 °C","90 °C","4 бар","1,5 бар","24 В","26 В","28 В","80 %"))
            assertTrue(value,output.contains(value))
    }
    @Test fun reserved(){
        val p=ExtraSnapshot.ENGINE
        val raw="00 FF FF FF FE FF FF FB FE"
        val rows=p.decode(65263,raw,setOf(0))!!
        assertTrue(rows[0].endsWith("ошибка сигнала"))
        assertTrue(rows[3].endsWith("служебный код"))
        assertTrue(p.decode(65263,raw,setOf(1))!!.none{it.contains("SPN")})
        assertNull(p.decode(65263,raw+"&"+raw,setOf(0)))
        assertTrue(p.decode(61444,"00 00 00 00 00 FB FF FF FF",setOf(0))!!.first().endsWith("служебный код"))
    }
    @Test fun scania(){
        val r=BrandParameterCalc.decode("EMS S8 · 18FF8700","7D 2A 45 FF FF FF 03 FF")
        for(s in listOf("50.0%","ожидание","5 мин","перегрев КПП","нет реагента","фильтра · да"))assertTrue(s,r.contains(s))
        assertEquals("Нет данных",BrandParameterCalc.decode("EMS S8 · 18FF8700","FFFFFFFFFFFFFFFF"))
    }
}