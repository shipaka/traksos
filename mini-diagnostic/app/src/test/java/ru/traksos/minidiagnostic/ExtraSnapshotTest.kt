package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class ExtraSnapshotTest {
    @Test fun gate(){
        val cmd="*608V00_FF_87"
        assertNull(CdpJ1939Envelope.wire(cmd,includeParameters=true))
        assertNull(CdpJ1939Envelope.wire(cmd,extra=ExtraSnapshot.SCANIA))
        assertNull(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=ExtraSnapshot.STANDARD))
        assertNotNull(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=ExtraSnapshot.SCANIA))
    }
    @Test fun voltage(){
        val p=ExtraSnapshot.STANDARD
        assertTrue(p.decode(65271,"00 FF FF FF FF E0 01 FF FF",setOf(0))!!.first().contains("24 В"))
        assertTrue(p.decode(65253,"00 C8 00 00 00 FF FF FF FF",setOf(0))!!.first().contains("10 ч"))
    }
    @Test fun scania(){
        val p=ExtraSnapshot.SCANIA
        assertNull(p.decode(0xFF87,"00 7D",setOf(0)))
        assertTrue(p.decode(0xFF87,"01 7D FF FF FF FF FF FF FF",setOf(1))!!.single().contains("нет данных"))
        val sent=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            val cmd=String(b).trim()
            sent.add(cmd)
            when(cmd){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                "*608V00_FF_86"->"00 56 FF FF FF FF FF FF FF"
                "*608V00_FF_87"->"00 7D FF FF FF FF FF FF FF"
                "*608V00_FF_81"->"00 A1 20 10 01 01 FF FF FF"
                else->"#"
            }
        },activeDm1Only=true,includeParameters=true,extra=p)
        assertNull(r.failure)
        assertTrue(r.closeConfirmed)
        assertTrue(r.additional.any{it.contains("50.0%")})
        assertTrue(r.additional.any{it.contains("XPI")})
        assertTrue(r.additional.any{it.contains("зарядка")})
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA","*608V00_FF_86","*608V00_FF_87","*608V00_FF_81","*607"),sent)
        assertTrue(r.parameters.isEmpty())
    }
    @Test fun emsGuardAndStop(){
        for(source in listOf("00","01")){
            val sent=mutableListOf<String>()
            val r=CdpJ1939ReferenceSession.run({b,_ ->
                val cmd=String(b).trim()
                sent.add(cmd)
                when(cmd){
                    "*607"->"1"
                    "*65B_6E_250"->"2"
                    "*608V00_FE_CA"->source+" 00 FF 00 00 00 00"
                    "*608V00_FF_86"->"00 56"
                    else->error("Unexpected request $cmd")
                }
            },activeDm1Only=true,includeParameters=true,extra=ExtraSnapshot.SCANIA)
            assertTrue(r.closeConfirmed)
            assertEquals("*607",sent.last())
            if(source=="00"){
                assertEquals("EXTRA_INVALID",r.failure)
                assertEquals(5,sent.size)
            }else{
                assertEquals(4,sent.size)
                assertTrue(r.additional.single().contains("пропущен"))
            }
        }
    }

    @Test fun powerDoesNotRequireEngineOrReadOtherParameters(){
        val p=ExtraSnapshot.POWER
        assertEquals(listOf(65271),p.keys)
        assertFalse(p.permits("*608V00_F0_04"))
        assertNull(CdpJ1939Envelope.wire(p.request(65271),extra=p))
        val sent=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            val cmd=String(b).trim()
            sent.add(cmd)
            when(cmd){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->"21 00 FF 00 00 00 00&22 00 FF 00 00 00 00"
                "*608V00_FE_F7"->"21 FF FF FF FF F4 01 E0 01&22 FF FF FF FF E0 01 FF FF&00 FF FF FF FF 00 00 00 00"
                else->error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=p)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA","*608V00_FE_F7","*607"),sent)
        assertNull(r.failure)
        assertTrue(r.closeConfirmed)
        assertTrue(r.parameters.isEmpty())
        assertTrue(r.additional.any{it.contains("SA 21 · SPN 158") && it.endsWith("24 В")})
        assertTrue(r.additional.any{it.contains("SA 21 · SPN 168") && it.endsWith("25 В")})
        assertTrue(r.additional.any{it.contains("SA 22 · SPN 158") && it.endsWith("недоступно")})
        assertFalse(r.additional.any{it.contains("SA 00 · SPN")})
        assertTrue(r.additional.any{it.contains("положение ключа")})
        assertNull(p.decode(65271,"21 00 00",setOf(33)))
        val dup="21 FF FF FF FF E0 01 FF FF"
        assertNull(p.decode(65271,"$dup&$dup",setOf(33)))
    }
    @Test fun powerCannotBypassInitOrDm1(){
        for(blocked in listOf("*65B_6E_250","*608V00_FE_CA","*608V00_FE_F7")){
            val sent=mutableListOf<String>()
            val r=CdpJ1939ReferenceSession.run({b,_ ->
                val cmd=String(b).trim()
                sent.add(cmd)
                when(cmd){
                    blocked->"!"
                    "*607"->"1"
                    "*65B_6E_250"->"2"
                    "*608V00_FE_CA"->"21 00 FF 00 00 00 00"
                    else->error(cmd)
                }
            },activeDm1Only=true,includeParameters=true,extra=ExtraSnapshot.POWER)
            assertTrue(r.closeConfirmed)
            assertNotNull(r.failure)
            assertEquals(blocked,sent[sent.lastIndex-1])
            assertEquals("*607",sent.last())
            assertFalse(r.additional.any{it.contains("SPN 158")})
        }
    }
}