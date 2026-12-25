package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.*

class LiveNetworkGroupsTest {
    @Test fun catalogGroupsDecodeOnlyMatchingSources(){
        val groups=ExtraSnapshot.entries.filter { it.catalogFields }
        assertTrue(groups.size>=22)
        for(group in groups)for(pgn in group.keys){
            assertTrue(pgn in 61440..65279)
            val payload="0B 00 00 00 00 00 00 00 00"
            val rows=group.decode(pgn,payload,setOf(11))!!
            assertTrue(group.name,rows.any{it.contains("SA 0B · SPN ")})
            assertFalse(group.decode(pgn,payload,setOf(12))!!.any{it.contains(" · SPN ")})
            assertNull(group.decode(pgn,payload+" & "+payload,setOf(11)))
        }
    }
    private fun data(raw:String)=CdpJ1939Envelope.parseLogical(raw)
    private fun report(dm1:CdpJ1939Reply?,dm2:CdpJ1939Reply?,closed:Boolean=true,
        failure:String?=null,attemptedDm2:Boolean=false):CdpJ1939ReferenceReport {
        val result=buildMap {
            dm1?.let{put(CdpEmissionRead.DM1,it)}
            dm2?.let{put(CdpEmissionRead.DM2,it)}
        }
        val steps=if(attemptedDm2)listOf(CdpJ1939ReferenceStep(CdpJ1939Envelope.request(CdpEmissionRead.DM2),null)) else emptyList()
        return CdpJ1939ReferenceReport(steps,result,failure,closed)
    }
    @Test fun separateHistoryFromActiveAndMissing(){
        val zero="00 FF 00 00 00 00"
        val ref=report(data("0B $zero&00 $zero"),data("0B $zero"))
        val rows=networkSourceRows(ref,true,true)
        assertTrue(rows[1].contains("SA 00 · DM1 кодов 0 · DM2 нет данных"))
        assertTrue(rows[2].contains("SA 0B · DM1 кодов 0 · DM2 кодов 0"))
        assertTrue(rows.any{it.contains("DM2 · полных списков источников 1/2") && it.contains("без ответа 1")})
        assertFalse(networkSourceRows(ref,true,false).any { it.contains("кодов 0") })
    }
    @Test fun bothMemoryTypesNeverSummarizePartialAsZero(){
        val zero=data("0A 00 FF 00 00 00 00")
        for (raw in listOf("0A 00 FF", "0A 00 FF FF FF FF FF",
                "0A 00 FF 6E 00 03 82", "0A 00 FF 00 00 00 00&#")) {
            for ((dm1,dm2) in listOf(data(raw) to zero,zero to data(raw))) {
                val rows=networkSourceRows(report(dm1,dm2),true,true)
                val source=rows.single{it.startsWith("SA 0A")}
                val affected=if(dm1==data(raw))source.substringAfter("DM1 ").substringBefore(" · DM2") else source.substringAfter("DM2 ")
                assertFalse(raw,affected.startsWith("кодов 0"))
                assertTrue(raw,affected.contains("не подтверждено")||affected.contains("частично"))
                assertTrue(rows.any{it.contains("чтение не полностью подтверждено")})
            }
        }
    }
    @Test fun currentLampDistinguishesActiveAndStoredZero(){
        val zero=data("0A 00 FF 00 00 00 00")
        for (shift in 0..6 step 2){
            val lamp=(1 shl shift).toString(16).padStart(2,'0')
            val lit=data("0A $lamp FF 00 00 00 00")
            val active=networkSourceRows(report(lit,zero),true,true)
            assertTrue(active.any{it.contains("DM1 не подтверждено · DM2 кодов 0")})
            val stored=networkSourceRows(report(zero,lit),true,true)
            assertTrue(stored.any{it.contains("DM1 кодов 0 · DM2 кодов 0")})
            assertTrue(stored.count{it.contains("только ответившие адреса")}==2)
        }
    }
    @Test fun missingResponseReasonsAreIndependent(){
        val active=data("00 00 FF 6E 00 03 02")
        for((reply,expected) in listOf(CdpJ1939Reply.NoData to "нет данных",
            CdpJ1939Reply.Invalid to "неверный ответ",CdpJ1939Reply.AdapterError to "ошибка адаптера",
            null to "не запрашивалось")){
            val rows=networkSourceRows(report(active,reply),true,true)
            assertTrue(rows.any{it.contains("DM2 $expected")})
            assertTrue(rows.any{it.contains("DM2 · $expected · число ошибок неизвестно")})
            assertFalse(rows.any{it.contains("DM2 кодов 0")})
        }
        val attempted=networkSourceRows(report(active,null,attemptedDm2=true),true,true)
        assertTrue(attempted.any{it.contains("DM2 ответ не получен")})
        assertFalse(networkSourceRows(report(active,null),false,true).any{it.contains("DM2")})
        val noSources=networkSourceRows(report(CdpJ1939Reply.NoData,CdpJ1939Reply.AdapterError),true,true)
        assertTrue(noSources.first().contains("Нет распознанных адресов"))
        assertTrue(noSources.any{it.contains("DM2 · ошибка адаптера")})
    }
    @Test fun partialRecordsAndUnconfirmedSessionKeepActualCountWithoutSuccess(){
        val partial=data("03 00 FF 6E 00 03 02 01 00 03 80")
        val zero=data("03 00 FF 00 00 00 00")
        val rows=networkSourceRows(report(zero,partial),true,true)
        assertTrue(rows.any{it.contains("DM2 распознано кодов 1, не разобрано 1 · частично")})
        for(ref in listOf(report(zero,zero,closed=false),report(zero,zero,failure="EXTRA_NO_RESPONSE"))){
            val result=networkSourceRows(ref,true,true)
            assertFalse(result.any{it.contains("кодов 0")})
            assertTrue(result.any{it.contains("чтение не полностью подтверждено")})
        }
        val positive=networkSourceRows(report(zero,zero),true,true)
        assertTrue(positive.any{it.contains("DM1 кодов 0 · DM2 кодов 0")})
        assertTrue(positive.count{it.contains("только ответившие адреса")}==2)
    }
}
