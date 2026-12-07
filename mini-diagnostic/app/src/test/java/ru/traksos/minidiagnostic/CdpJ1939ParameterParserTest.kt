package ru.traksos.minidiagnostic
import org.junit.Test
class CdpJ1939ParameterParserTest {
    @Test fun contextualEightBytesAndUnavailable() {
        val r=CdpJ1939ParameterParser.parse(CdpJ1939ParameterRead.EEC1,"00 FF FF FF 00 32 FF FF FF&03 FF FF FF FF FF FF FF FF",setOf(0,3)) as CdpJ1939ParameterReply.Data
        check(r.readings[0].values["rpm"]==1600.0)
        check(r.readings[1].values.values.all{it==null})
    }
    @Test fun separatesUnassociatedSourceAndNoData() {
        val r=CdpJ1939ParameterParser.parse(CdpJ1939ParameterRead.ET1,"01 78 FF FF FF FF FF FF FF&#",setOf(0)) as CdpJ1939ParameterReply.Data
        check(r.readings.isEmpty() && r.unassociatedSources==listOf(1) && r.noDataSegments==1)
        check(CdpJ1939ParameterParser.parse(CdpJ1939ParameterRead.ET1,"#",setOf(0))==CdpJ1939ParameterReply.NoData)
    }
    @Test fun rejectsAmbiguousFrames() {
        val read=CdpJ1939ParameterRead.EFL_P1
        for(s in listOf("00 00 FF","FE FF FF FF FF FF FF FF FF","00 FF FF FF FF FF FF FF FF&00 FF FF FF FF FF FF FF FF","00 FF FF FF FF FF FF FF FF&","00 FF FF FF FF FF FF FF FF\r"))
            check(CdpJ1939ParameterParser.parse(read,s,setOf(0))==CdpJ1939ParameterReply.Invalid)
        check(CdpJ1939ParameterParser.parse(read,"FF",setOf(0))==CdpJ1939ParameterReply.AdapterError)
    }
}
