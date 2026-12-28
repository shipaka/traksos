package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939ParameterReportTest {
    private val lines=listOf(
        "0 0CF00400 FF FF FF 00 32 FF FF FF",
        "5 0CF00400 FF FF FF 00 00 FF FF FF",
        "10 0CF00400 FF FF FF FF FF FF FF FF",
        "15 0CF00401 FF FF FF 00 32 FF FF FF")
    @Test fun summaryKeepsUnavailableAndZeroSeparate(){
        val result=MiniJ1939ParameterImport.parse(lines.joinToString("\n"),0)
        assertEquals(3,result.rows.size)
        assertEquals(1,result.skipped)
        val rpm=MiniJ1939ParameterReport.summarize(result).single{it.signal.spn==190}
        assertEquals(2,rpm.available)
        assertEquals(1,rpm.unavailable)
        assertEquals(0.0,rpm.minimum!!,0.0)
        assertEquals(1600.0,rpm.maximum!!,0.0)
        assertNull(rpm.latest)
        assertEquals("об/мин",rpm.unit)
        val summary=MiniJ1939ParameterReport.summaryValues(rpm)
        assertEquals("Мин: 0.000000 об/мин · Макс: 1600.000000 об/мин · Последнее: недоступно в последнем отсчёте поля",summary)
        assertEquals("Мин: нет измеренных значений · Макс: нет измеренных значений · Последнее: недоступно в последнем отсчёте поля",
            MiniJ1939ParameterReport.summaryValues(rpm.copy(available=0,unavailable=1,minimum=null,maximum=null)))
        assertTrue(MiniJ1939ParameterReport.summaryValues(rpm.copy(latest=0.0)).endsWith("Последнее: 0.000000 об/мин"))
        val csv=MiniJ1939ParameterReport.csv(result)
        assertTrue(csv.contains("\"OFFLINE_CAN\";\"0\";\"0\";\"61444\";\"190\";\"rpm\""))
        assertTrue(csv.contains("\"OBSERVED\";\"0.000000\""))
        assertTrue(csv.contains("\"UNAVAILABLE\";\"\""))
        assertFalse(csv.contains("VERIFIED_ECU"))
    }
    @Test fun exportIncludesAllRowsBeyondPreview(){
        val input=List(200){"0 0CF00400 FF FF FF 00 32 FF FF FF"}.joinToString("\n")
        // All frames intentionally share a timestamp; duplicate timestamps are valid.
        val result=MiniJ1939ParameterImport.parse(input,0)
        assertEquals(200,result.rows.size)
        val csv=MiniJ1939ParameterReport.csv(result)
        assertEquals(200,csv.lineSequence().count{it.contains(";\"190\";\"rpm\";")})
    }
    @Test fun rejectsMalformedInputWithoutPartialSummary(){
        val result=MiniJ1939ParameterImport.parse(lines.first()+"\ninvalid",0)
        assertNotNull(result.error)
        assertTrue(MiniJ1939ParameterReport.summarize(result).isEmpty())
        assertTrue(runCatching{MiniJ1939ParameterReport.csv(result)}.isFailure)
    }
}
