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
}
