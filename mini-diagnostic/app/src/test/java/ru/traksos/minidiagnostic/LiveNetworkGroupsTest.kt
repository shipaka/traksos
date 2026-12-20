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
    @Test fun separateHistoryFromActiveAndMissing(){
        fun ecu(sa:Int)=CdpJ1939EcuReply(sa,emptyList(),emptyList(),0)
        val report=CdpJ1939ReferenceReport(emptyList(),mapOf(
            CdpEmissionRead.DM1 to CdpJ1939Reply.Data(listOf(ecu(11),ecu(0)),0),
            CdpEmissionRead.DM2 to CdpJ1939Reply.Data(listOf(ecu(11)),0)),null,true)
        val rows=networkSourceRows(report,true,true)
        assertTrue(rows[1].contains("SA 00 · DM1 кодов 0 · DM2 нет данных"))
        assertTrue(rows[2].contains("SA 0B"))
        assertFalse(networkSourceRows(report,true,false).any { it.contains("кодов 0") })
    }
}