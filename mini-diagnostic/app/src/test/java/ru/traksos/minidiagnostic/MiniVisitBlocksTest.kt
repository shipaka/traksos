package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class MiniVisitBlocksTest {
    private val route=MiniFieldNetwork.route
    private val base=listOf("ISUZU_B67_HDOBD_TYPE_II_CONFIRMED","J1939_ROUTE_"+route.name)
    private val closed="J1939_RESULT_"+route.name+"_CLOSE_OK"
    private val zero="00 FF 00 00 00 00 FF FF"
    private val one="00 FF 6E 00 03 02 FF FF"
    private fun session(tags:List<String>,network:Boolean=true,outcome:String="SPP_CONNECTED"):List<String>{
        val mode=if(network)"j1939pilot" else "obdCan"
        val family=if(network)"ISUZU_F_B67" else "NOVUS"
        return listOf("START UTC_EPOCH_MS=11 MODE="+mode)+tags.map{"12 EVENT "+it}+
            listOf("80 END "+outcome+" private | SELECTED VISIT_VABC01234_"+family+" · private")
    }
    private fun snapshot(read:CdpEmissionRead,reply:CdpJ1939Reply)=
        J1939DtcSnapshotLog.rows(route,read,reply).map{"J1939_SNAPSHOT_V1 "+it}
    private fun dm1(value:String)=snapshot(CdpEmissionRead.DM1,CdpJ1939Envelope.parseLogical(value))
    private fun dm2(value:String)=snapshot(CdpEmissionRead.DM2,CdpJ1939Envelope.parseLogical(value))

    @Test fun perSourcePerStatusDoesNotFillAnAbsentListOrCopyAFreeField(){
        val tags=base+dm1("00 $zero&03 $one&79 $one")+dm2("00 $zero&0B $one")+closed
        val rows=MiniVisitBlocks.rows(session(tags))
        assertEquals(8,rows.size)
        assertTrue(rows.all{it.split(',').size==13 && "private" !in it})
        assertTrue(rows.any{",03,TRANSMISSION,DM1,OBSERVED,1,,110,3,2" in it})
        assertTrue(rows.any{",03,TRANSMISSION,DM2,NO_REPLY,,,,," in it})
        assertTrue(rows.any{",0B,BRAKES,DM2,OBSERVED,1,,110,3,2" in it})
        assertTrue(rows.any{",79,UNKNOWN,DM1,OBSERVED," in it})
        assertEquals(2,rows.count{",ZERO,0," in it})
        val lost=MiniVisitBlocks.rows(session(tags.dropLast(1)))
        assertFalse(lost.any{",ZERO," in it})
        assertTrue(lost.any{",UNCONFIRMED,1,,110,3,2" in it})
    }

    @Test fun incompleteSkippedOrInvalidDataCannotTurnIntoAClearList(){
        val tags=base+dm1("0B $zero&#")+closed
        val rows=MiniVisitBlocks.rows(session(tags))
        assertTrue(rows.any{",DM1,PARTIAL,,,,," in it})
        assertTrue(rows.any{",DM2,NOT_RECORDED," in it})
        assertTrue(MiniVisitBlocks.rows(session(tags+dm1("0B $one"))).isEmpty())
        assertTrue(MiniVisitBlocks.rows(session(tags.map{it.replace("SA=11","SA=254")})).isEmpty())
        assertTrue(MiniVisitBlocks.rows(session(tags.map{it.replace("SA=11","SA=11,private")})).isEmpty())
        assertTrue(MiniVisitBlocks.rows(session(tags+listOf("J1939_ROUTE_CAN_6_14_250"))).isEmpty())
        assertTrue(MiniVisitBlocks.rows(session(tags)+session(tags)).isEmpty())
        val silent=MiniVisitBlocks.rows(session(base+dm1("#")+closed))
        assertTrue(silent.any{",DM1,NO_DATA," in it})
        assertFalse(silent.any{"ZERO" in it})
    }

    @Test fun pagedCodesAndNoDuplicatePages(){
        val tags=base+dm1("03 00 FF"+" 6E 00 03 7F".repeat(101))
        val rows=MiniVisitBlocks.rows(session(tags+closed))
        assertEquals(101,rows.count{",DM1,OBSERVED,101,,110,3," in it})
        assertTrue(MiniVisitBlocks.rows(session(tags+tags.last()+closed)).isEmpty())
        assertEquals(100,MiniVisitBlocks.rows(session(tags.dropLast(1)+closed)).count{",DM1,PARTIAL," in it})
    }

    @Test fun obdTwoStatusesStaySeparateWithNoExtraQueries(){
        val events=mutableListOf<String>()
        val sent=mutableListOf<String>()
        val replies=linkedMapOf("*650" to "*1","*652_9_8" to "*ISO 15765-4 (CAN 11-500)",
            "*608 02 01 00" to "*01 41 00 01 00 00 00","*608 01 03" to "*01 43 02 00 87 01 07",
            "*608 01 07" to "*01 47 01 00 87","*607" to "*1","*203" to "*0 2447")
        val reply=MiniObdCan.read(MiniObdVehicle.FIELD_AUTO,{cmd,_->sent.add(cmd);replies.getValue(cmd)},{events.add(it)})
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,reply.outcome)
        assertEquals(replies.keys.toList(),sent)
        val lines=session(events,false)
        val rows=MiniVisitBlocks.rows(lines)
        assertEquals(3,rows.size)
        assertEquals(2,rows.count{",P0087," in it})
        assertTrue(rows.all{it.split(',').size==13 && ",NOVUS," in it && ",ISO_11_500,,ENGINE," in it})
        assertTrue(rows.any{",PENDING,OBSERVED,1,P0087,,," in it})
        assertTrue(MiniVisitBlocks.rows(lines.map{it.replace("P0107","P0107,private")}).isEmpty())
        val dir=Files.createTempDirectory("mini-blocks").toFile()
        try{
            val file=dir.resolve("session.log").apply{writeText(lines.joinToString("\n")+"\n")}
            val out=ByteArrayOutputStream()
            MiniVisitBlocks.write(out,listOf(file))
            assertEquals(listOf(MiniVisitBlocks.header)+rows,out.toString("UTF-8").trimEnd().lines())
        }finally{dir.deleteRecursively()}
    }

    @Test fun legacyAndOversizedLists(){
        val tags=mutableListOf("OBD614_CAN_29_250","OBD614_PID00_OK","OBD614_STORED_255","OBD614_PENDING_0")
        assertTrue(MiniVisitBlocks.rows(session(tags,false)).any{",COUNT_ONLY,255," in it})
        MiniVisitBlocks.record(3,List(255){"P0087"}){tags.add(it)}
        assertTrue(tags.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        val rows=MiniVisitBlocks.rows(session(tags,false))
        assertEquals(255,rows.count{",P0087," in it})
        assertTrue(rows.any{",PENDING,ZERO,0," in it})
        assertTrue(MiniVisitBlocks.rows(session(tags.dropLast(1),false)).isEmpty())
        assertTrue(MiniVisitBlocks.rows(session(tags,false,"FAILED")).none{",ZERO," in it})
    }
}
