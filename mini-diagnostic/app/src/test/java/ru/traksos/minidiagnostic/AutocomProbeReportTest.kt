package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomProbeReportTest {
    @Test fun serialRedacted(){
        val o=BenchMetaObservation(BenchMetaKey.SERIAL,"123456789",null)
        val s=AutocomProbeReport.line(BenchMetaKey.SERIAL,ExchangeSnapshot(ExchangeState.COMPLETE,o,null),11,32)
        assertFalse(s.contains("123456789"))
        assertTrue(s.contains("32 мс"))
        assertTrue(s.contains("11 байт"))
    }
    @Test fun timeoutDoesNotExposeRawData(){
        val s=AutocomProbeReport.line(BenchMetaKey.DEVICE,ExchangeSnapshot(ExchangeState.FAILED,null,ExchangeFailure.TIMEOUT),0,2200)
        assertTrue(s.contains("TIMEOUT"))
        assertTrue(s.contains("0 байт"))
    }
    @Test fun observedVoltage(){
        val o=BenchMetaObservation(BenchMetaKey.VOLTAGE,"2415",1)
        assertTrue(AutocomProbeReport.line(BenchMetaKey.VOLTAGE,ExchangeSnapshot(ExchangeState.COMPLETE,o,null),8,42).contains("24.15 В"))
    }
    @Test fun wrongKeyNotInterpreted(){
        val o=BenchMetaObservation(BenchMetaKey.SERIAL,"123456789",null)
        assertFalse(AutocomProbeReport.line(BenchMetaKey.FIRMWARE,ExchangeSnapshot(ExchangeState.COMPLETE,o,null),11,42).contains("123456789"))
    }
}
