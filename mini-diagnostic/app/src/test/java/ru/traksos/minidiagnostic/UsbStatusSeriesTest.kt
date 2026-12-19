package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class UsbStatusSeriesTest {
    private val group="*608_87_A8_F2_22_1D_01_FF_FF_FF_FF"
    @Test fun timingAndBoundaries() {
        val s=UsbStatusSeries()
        s.line("1/5",true,"*64B_07_87_A8_F2_3E_FF_FF_FF_FF_FF_FF",1,100)
        s.line("1/5",false,"*2",2,200)
        s.line("1/5",true,"*203",37870,26523)
        s.line("1/5",false,"*1 2541",37888,42425)
        s.line("1/5",true,group,37902,79295)
        s.line("1/5",false,"*98 29 1 0 0 255 255",37903,80100)
        s.line("1/5",true,group,37904,80200)
        s.line("1/5",false,"*!",37905,80300)
        s.line("1/5",true,"*607",37906,80400)
        s.line("1/5",false,"*1",37907,80500)
        s.line("1/5",true,"*203",37908,80600)
        s.line("1/5",false,"*0 2500",37909,80700)
        val rows=s.rows()
        assertTrue("25,41 В" in rows[1] && "36,870 мс" in rows[1])
        assertTrue("запросов 2" in rows[1])
        assertTrue("Нет подтверждённого" in rows[2])
    }
    @Test fun neverCrossDevicesOrInterveningCommands() {
        val s=UsbStatusSeries()
        s.line("1/5",true,"*203",1,10)
        s.line("1/5",false,"*1 2541",2,20)
        s.line("1/9",true,group,3,30)
        s.line("1/5",true,"*201",4,40)
        s.line("1/5",false,"*3201",5,50)
        s.line("1/5",true,group,6,60)
        assertFalse("Серия " in s.rows().last())
    }
    @Test fun delayedPairAndBadVoltage() {
        val s=UsbStatusSeries()
        s.line("1/5",true,"*608_08_80_40_F2_03_17_03_0D",1,10)
        s.line("1/5",false,"*255",2,20)
        s.line("1/5",false,"*!",3,30)
        s.line("1/5",true,"*203",4,40)
        s.line("1/5",false,"*0 2540",5,50)
        s.line("1/5",true,"*203",6,60)
        s.line("1/5",false,"*1 9999",7,70)
        assertTrue("Сразу после *255" in s.rows().last())
        assertTrue("Не распознано" in s.rows().first())
    }
}
