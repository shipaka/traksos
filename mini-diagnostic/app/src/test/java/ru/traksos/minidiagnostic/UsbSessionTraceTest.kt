package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class UsbSessionTraceTest {
    private val open="*644_07_81_A4_F2_3E"
    private val read="*608_87_A4_F2_21_03_FF_FF_FF_FF_FF"
    @Test fun stageAndTiming() {
        val trace=UsbSessionTrace()
        trace.line("1/9",true,open,1,1000)
        trace.line("1/5",true,CdpJ1939Route.CAN_6_14_250.initCommand,2,2000)
        trace.line("1/9",false,"*2",3,3563777)
        trace.line("1/9",true,read,4,5000000)
        trace.line("1/9",false,"*!",5,5961200)
        trace.line("1/5",false,"*!",6,8002000)
        val rows=trace.rows()
        assertTrue(rows.first().contains("при открытии · 1 · на запросе 608/609 · 1"))
        assertTrue(rows[1].contains("3562,777 мс"))
        assertTrue(rows[2].contains("961,200 мс"))
        assertTrue(rows[2].contains("21 03"))
        assertTrue(rows[3].contains("J1939"))
    }
    @Test fun delayedPairRequiresSameDeviceAndAdjacentInput() {
        val t=UsbSessionTrace()
        val q="*608_08_80_40_F2_03_17_03_0D"
        t.line("1/5",true,q,1,1)
        t.line("1/5",false,"*255",2,2)
        t.line("1/9",false,"*!",3,3)
        assertTrue(t.rows().isEmpty())
        t.line("1/5",false,"*!",4,4)
        assertTrue(t.rows().last().contains("TX 1 → RX 2 → RX 4"))
        t.line("1/5",true,q,5,5)
        t.line("1/5",false,"*255",6,6)
        t.line("1/5",true,"*203",7,7)
        t.line("1/5",false,"*!",8,8)
        assertEquals(2,t.rows().size)
    }
    @Test fun noInferredAck() {
        val t=UsbSessionTrace()
        t.line("1/9",true,open,1,10)
        t.line("1/9",true,read,2,20)
        t.line("1/9",false,"*2",3,30)
        t.line("1/9",false,"*!",4,40)
        t.line("1/9",true,open,5,50)
        assertTrue(t.rows().first().contains("подтверждено *2 · 0"))
        assertTrue(t.rows().last().contains("без ответа"))
    }
    @Test fun splitByExactSelectorAndSpeed() {
        val trace=UsbSessionTrace()
        val slow=CdpJ1939Route.CAN_6_14_250.initCommand
        trace.line("1/1",true,slow,1,1000)
        trace.line("1/1",false,"*!",2,7901000)
        trace.line("1/1",true,slow,3,8000000)
        trace.line("1/1",false,"*2",4,8200000)
        trace.line("1/2",true,CdpJ1939Route.CAN_6_14_500.initCommand,5,8300000)
        val rows=trace.rows().filter { it.startsWith("65B") }
        assertEquals(2,rows.size)
        assertTrue("попыток 2" in rows[0] && "7900.0–7900.0" in rows[0])
        assertTrue("без однозначного результата 1" in rows[1] && "До *!" !in rows[1])
    }
}
