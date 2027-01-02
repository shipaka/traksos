package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

class MiniHistorySessionsTest {
    private fun session(mode:String="j1939pilot",events:List<String>,end:String="SPP_CONNECTED")=
        (listOf("START UTC_EPOCH_MS=1000 MODE=$mode")+events.map{"1 EVENT $it"}+"2 END $end").joinToString("\n",postfix="\n")

    @Test fun sameVehicleAndDateAreSeparateFilesAndTechnicalPairingsStayOut(){
        val directory=Files.createTempDirectory("mini-history").toFile()
        try{
            val format=SimpleDateFormat("dd.MM.yyyy HH:mm:ss",Locale.ROOT).apply{timeZone=TimeZone.getTimeZone("UTC")}
            val first=session(events=List(100){"NO_REPLY"},end="CANCELLED | SELECTED Scania · G · 2011")
            fun read(id:Int,log:String)=miniHistorySession(directory.resolve("$id.log").apply{writeText(log)},format)
            val rows=(0..16).map{requireNotNull(read(it,first))}
            assertEquals(17,rows.map{it.file}.distinct().size)
            assertEquals("Scania · G · 2011",rows.first().title)
            assertEquals("Опрос отменён",rows.first().detail)
            assertEquals(rows,miniHistoryMatches(rows,"scania   2011 01.01.1970"))
            assertTrue(miniHistoryMatches(rows,"Volvo").isEmpty())
            assertEquals(2,miniReferenceLastPage(rows.size,MINI_HISTORY_PAGE))
            assertNull(read(18,session("link",emptyList())))
            val visit=session("obdCan",emptyList(),"SPP_CONNECTED ok | SELECTED VISIT_VABCD1234_NOVUS · Daewoo")
            val siblings=listOf(20,21).map{requireNotNull(read(it,visit))}
            assertTrue(siblings.all{it.title=="Daewoo" && "VABCD1234" in it.detail})
            assertEquals(siblings,miniHistoryMatches(siblings,"vabcd1234"))
            assertEquals("Запись прервана",read(19,first.dropLast(1))?.detail)
        }finally{directory.deleteRecursively()}
    }

    private fun sae(route:String,sa:Int,read:String="DM1")=listOf(
        "J1939_SNAPSHOT_V1 DTC ROUTE=$route READ=$read STATE=DATA SOURCES=1 EMPTY=0",
        "J1939_SNAPSHOT_V1 DTC ROUTE=$route READ=$read SA=$sa STATE=COMPLETE COUNT=1 UNRESOLVED=0 CODES=110/3/2"
    )

    @Test fun sameSourceOnDifferentRoutesAndRepeatedFaultsKeepTheirContext(){
        val log=session(events=sae("CAN_6_14_250",0)+sae("CAN_6_14_250",0,"DM2")+
            sae("CAN_6_14_500",0)+sae(CdpJ1939Eobd.RESULT_KEY,11))
        val blocks=miniHistoryBlocks(log)
        assertEquals(3,blocks.size)
        assertEquals(listOf(2,1,1),blocks.map{it.codes.size})
        assertEquals(listOf("SPN 110 / FMI 3","SPN 110 / FMI 3"),blocks.first().codes.map{it.code})
        assertEquals(2,blocks.first().codes.map{it.status}.distinct().size)
        assertTrue(blocks.all{block->block.codes.all{"кандидат" in it.status}})
        assertTrue("скорость не определена" in blocks.last().source)
        assertEquals(miniSourceTitle(11),blocks.last().title)
        assertTrue(miniHistoryBlocks(log+log).isEmpty())
        assertTrue(miniHistoryBlocks(log.dropLast(1)).isEmpty())
        assertTrue(miniHistoryBlocks(log.replace("SA=0","SA=255")).isEmpty())
        val single=sae("CAN_6_14_250",0)
        assertTrue(miniHistoryBlocks(session(events=single+single)).isEmpty())
        assertTrue(miniHistoryBlocks(session(events=single+single.last())).isEmpty())
        assertTrue(miniHistoryBlocks(session(events=single.drop(1))).isEmpty())
        assertTrue(miniHistoryBlocks(log.replace("SOURCES=1","SOURCES=2")).isEmpty())
        assertTrue(miniHistoryBlocks(session(events=listOf(
            "J1939_SNAPSHOT_V1 DTC ROUTE=CAN_6_14_250 READ=DM1 STATE=NO_DATA"))).isEmpty())
    }

    @Test fun onlyRecordedObdCodesGetCardsAndStoredAndPendingRemainSeparate(){
        val tags=listOf("OBD614_CAN_11_500","OBD614_PID00_OK","OBD614_STORED_1","OBD614_PENDING_1")
        val lists=listOf("FIELD_LIST_3_0_P0650","FIELD_LIST_7_0_P0650")
        val end="SPP_CONNECTED detail | SELECTED VISIT_VABC01234_NOVUS · Daewoo"
        val log=session("obdCan",tags+lists,end)
        val faults=miniHistoryBlocks(log).single().codes
        assertEquals(listOf("P0650","P0650"),faults.map{it.code})
        assertEquals(2,faults.map{it.status}.distinct().size)
        assertFalse(faults.first().title=="Код неисправности")
        assertTrue(miniHistoryBlocks(session("obdCan",tags,end)).isEmpty())
        assertTrue(miniHistoryBlocks(log.replace("SPP_CONNECTED","FAILED")).isEmpty())
        assertTrue(miniHistoryBlocks(log.replace("P0650","P0000")).isEmpty())
    }

    @Test fun olderObdCaptureRequiresSingleSessionAndConfirmedTransmission(){
        fun packet(text:String)=(text+"\r").toByteArray().joinToString(" "){it.toInt().toString(16).padStart(2,'0')}
        val log=buildString{
            appendLine("START UTC_EPOCH_MS=1 MODE=obdCan")
            fun pair(q:String,r:String){
                appendLine("1 TX_ATTEMPT "+packet(q))
                appendLine("1 EVENT TX_OK")
                appendLine("1 RX "+packet(r))
            }
            pair("*650","*1")
            pair("*652_9_8","*ISO 15765-4 (CAN 11-500)")
            appendLine("1 EVENT OBD614_PID00_OK")
            pair("*608 01 03","*01 43 01 00 87")
            appendLine("1 EVENT OBD614_STORED_1")
            appendLine("2 END SPP_CONNECTED detail")
        }
        assertTrue("P0087" in miniHistoryDetails(log).single())
        assertTrue(miniHistoryDetails(log+log).isEmpty())
        assertTrue(miniHistoryDetails(log.replace("TX_OK","TX_FAILED")).isEmpty())
        assertTrue(miniHistoryDetails(log.replace("SPP_CONNECTED","FAILED")).isEmpty())
    }
}
