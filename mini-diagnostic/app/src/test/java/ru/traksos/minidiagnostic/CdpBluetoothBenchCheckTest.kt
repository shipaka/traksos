package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpBluetoothBenchCheckTest {
    private val prep=mapOf("*203" to "*0 2400","*20A" to "*CDP+","*200" to "*123456","*201" to "*3201","*60b" to "*128","*60bc" to "*121")
    private fun port(p:CdpBtBenchProfile,asked:MutableList<Pair<String,Long>>,opening:String,next:String?=null,close:String="*1"):(String,Long)->String={cmd,ms->
        asked.add(cmd to ms)
        when(cmd){p.opening->opening;p.next->checkNotNull(next);p.closing->close;else->prep.getValue(cmd)}
    }
    @Test fun allExactProfilesReproduceOnlyAuthorizedBenchSteps(){
        assertEquals(19,CdpBtBenchProfile.entries.size)
        for(p in CdpBtBenchProfile.entries){
            val asked=mutableListOf<Pair<String,Long>>()
            val opening=when(p){
                CdpBtBenchProfile.TEBS_SIDE,CdpBtBenchProfile.ISUZU_F_ABS->"*No respons"
                CdpBtBenchProfile.WKS_SIDE,CdpBtBenchProfile.WABCO_SUSPENSION->"*No answer to 5baud init!"
                CdpBtBenchProfile.VOLVO_FM12_ENGINE->"*Wrong cable!"
                CdpBtBenchProfile.ISUZU_F_ENGINE,CdpBtBenchProfile.ISUZU_N_ENGINE,CdpBtBenchProfile.VOLVO_FH4_ENGINE,CdpBtBenchProfile.VOLVO_FH4_EBS->"*255"
                else->"*256"
            }
            val rx=if(p.next=="*606T")"" else "*255"
            val events=mutableListOf<String>()
            val r=CdpBluetoothBenchCheck.run(p,true,port(p,asked,opening,rx)){events.add(it)}
            assertEquals(p.name,CdpBluetoothBenchCheck.Stage.COMPLETE,r.stage)
            assertTrue(r.close)
            assertEquals(p.name,if(p==CdpBtBenchProfile.TEBS_E_SIDE)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
            assertEquals(p.opening,asked[11].first)
            val expected=if(p.next=="*606T")35000L else 5000L
            if(p.next!=null)assertEquals(expected,asked.single{it.first==p.next}.second)
            assertEquals(p.closing,asked[asked.lastIndex-1].first)
            assertEquals("*203",asked.last().first)
            assertTrue(r.lines(p).any{it.contains("Ошибки не запрашивались")})
            assertFalse(asked.any{it.first.contains("2E_FD") || it.first=="*608pFF" || it.first.contains("17_FF_FF")})
        }
        assertEquals("*607_01_20",CdpBtBenchProfile.WKS2_FRONT.closing)
        assertEquals("*607",CdpBtBenchProfile.TEBS_FRONT.closing)
        assertTrue(CdpBtBenchProfile.TEBS_SIDE.waitMs>=18096)
        assertTrue(CdpBtBenchProfile.WKS_SIDE.waitMs>=13635)
    }
    @Test fun userConfirmationAndExactIdentityBeforeAnyOpening(){
        val p=CdpBtBenchProfile.TEBS_E_SIDE
        var exchanges=0
        assertThrows(IllegalArgumentException::class.java){CdpBluetoothBenchCheck.run(p,false,{_,_->exchanges++;"*256"})}
        assertEquals(0,exchanges)
        val asked=mutableListOf<String>()
        val r=CdpBluetoothBenchCheck.run(p,true,{cmd,_->asked.add(cmd);if(cmd=="*201")"*3200" else prep.getValue(cmd)})
        assertEquals(CdpBluetoothBenchCheck.Stage.PREPARATION_FAILED,r.stage)
        assertFalse(p.opening in asked)
    }
    @Test fun noFrameWithoutConfirmedClosureNeverClaimsConnected(){
        val p=CdpBtBenchProfile.TEBS_E_FRONT
        val asked=mutableListOf<Pair<String,Long>>()
        val r=CdpBluetoothBenchCheck.run(p,true,port(p,asked,"*256","",close="*!"))
        assertEquals(CdpBluetoothBenchCheck.Stage.CLOSE_UNCONFIRMED,r.stage)
        assertEquals(CdpReadObservation.NO_FRAME,r.observation)
        assertEquals(MiniBenchOutcome.FAILED,r.outcome)
        assertFalse(r.close)
        val aborted=CdpBluetoothBenchCheck.run(p,true,{cmd,_->if(cmd=="*606T")throw java.io.IOException() else if(cmd==p.opening)"*256" else prep.getValue(cmd)})
        assertEquals(CdpBluetoothBenchCheck.Stage.INTERRUPTED,aborted.stage)
        assertNotEquals(CdpReadObservation.NO_FRAME,aborted.observation)
    }
    @Test fun scaniaExistingOemSeparateFromExplicitSae(){
        val scan=TruckCatalog.candidates.single{it.maker=="Scania"}
        val g=MiniSelectedRead.truck(VehicleKind.TRUCK,scan,"G",2013,null)!!
        val s=MiniSelectedRead.truck(VehicleKind.TRUCK,scan,"S",2018,null)!!
        assertTrue(MiniScaniaRead.supported(g));assertFalse(MiniScaniaRead.supported(s))
        assertEquals(27,MiniOemCoverageIndex.status("Scania","G",2013).scaniaAddresses)
        assertFalse(MiniOemCoverageIndex.status("Scania","S",2018).usable)
        assertFalse(MiniGenericJ1939.permitsExtra(ExtraSnapshot.SCANIA,null,true))
        assertFalse(MiniGenericJ1939.permitsExtra(ExtraSnapshot.SCANIA,g,false))
        assertTrue(MiniGenericJ1939.permitsExtra(ExtraSnapshot.SCANIA,g,true))
        assertFalse(ExtraSnapshot.SCANIA in MiniGenericJ1939.extraOptions(null,false))
        assertFalse(ExtraSnapshot.SCANIA in MiniGenericJ1939.extraOptions(g,false))
        assertTrue(ExtraSnapshot.SCANIA in MiniGenericJ1939.extraOptions(g,true))
        assertEquals(3,CdpBtBenchProfile.forTruck("Scania","G",2013).count{it.usbReadEvidence})
        assertTrue(CdpBtBenchProfile.forTruck("Scania","S",2018).none{it.usbReadEvidence})
        // Opening/cancelling the separate SAE selection leaves the OEM branch.
        // A completed SAE result remains visible only for its exact selection.
        assertTrue(MiniGenericJ1939.showSelectedScaniaSae(g,g,"  local truck  ","local truck",MiniReadBranch.NETWORK,"j1939pilot",false))
        assertFalse(MiniGenericJ1939.showSelectedScaniaSae(s,g,"local truck","local truck",MiniReadBranch.NETWORK,"j1939pilot",false))
        assertFalse(MiniGenericJ1939.showSelectedScaniaSae(g,g,"other","local truck",MiniReadBranch.NETWORK,"j1939pilot",false))
        assertFalse(MiniGenericJ1939.showSelectedScaniaSae(g,g,"local truck","local truck",MiniReadBranch.NETWORK,"j1939pilot",true))
        assertFalse(MiniGenericJ1939.showSelectedScaniaSae(g,g,"local truck","local truck",MiniReadBranch.OEM,"scaniaS6",false))
        assertFalse(MiniGenericJ1939.showSelectedScaniaSae(g,g,"local truck","local truck",MiniReadBranch.NETWORK,"btBench",false))
        val line=CdpJ1939Route.CAN_6_14_250
        assertTrue(MiniReadBranch.NETWORK.resolve(g,null,emptyList(),null,false) is MiniAutoRead.Blocked)
        assertEquals(MiniAutoRead.Network(setOf(line)),MiniReadBranch.NETWORK.resolve(g,null,listOf(line),null,false))
        assertTrue(MiniReadBranch.OEM.resolve(g,null,listOf(line),null,false) is MiniAutoRead.Blocked)
        val generic=CdpRecordedSelection.review(listOf(true to "*650",false to "*1",true to "*652_9_8",false to "*1"))
        assertTrue(generic.any{it.contains("название протокола не получено")})
        assertFalse(generic.any{it.contains("HeavyDuty · J1939-21")})
    }
    @Test fun existingScaniaReadDoesNotRequestDtcAfter255(){
        for(addr in listOf("00","2F","27")){
            val asked=mutableListOf<String>();val events=mutableListOf<String>();var open=false
            val r=MiniScaniaRead.read(addr,{cmd->asked.add(cmd);when{
                cmd.startsWith("*66A_")->{open=true;"*256"}
                cmd=="*608_1A_80"->"*255"
                cmd=="*607"->{open=false;"*1"}
                cmd=="*203" && open->"*1 2400"
                else->prep.getValue(cmd)
            }},{events.add(it)}){_,_->}
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
            assertTrue("S6_${addr}_ADAPTER_NO_DATA_255" in events)
            assertFalse(asked.any{it=="*608_17_FF_FF"})
            assertFalse(r.blocks.single().complete)
            assertTrue(r.blocks.single().summary.contains("не ноль"))
            assertFalse(r.blocks.single().summary.contains("Ошибок нет"))
        }
    }
    @Test fun parserDoesNotConvertMarkersIntoDtc(){
        assertEquals(CdpReply.AdapterError("ECU_NO_RESPONSE"),CdpReplyParser.parse("*No respons\r"))
        assertEquals(CdpReply.AdapterError("KLINE_NO_RESPONSE"),CdpReplyParser.parse("*No answer to 5baud init!\r"))
        assertEquals(CdpReply.Unknown,CdpReplyParser.parse("*No respons extra\r"))
        assertEquals(CdpReply.AdapterStatus("256",null),CdpReplyParser.parse("*256\r"))
        assertEquals(CdpReply.AdapterStatus("255",null),CdpReplyParser.parse("*255\r"))
    }
    @Test fun localJournalReplaysExactWks2TimeoutAndKeepsItOutOfVehicleHistory(){
        val p=CdpBtBenchProfile.WKS2_FRONT
        val rows=mutableListOf("START UTC_EPOCH_MS=1 MODE=btBench")
        var t=0L
        fun line(kind:String,data:String){rows.add("${t++} $kind $data")}
        fun hex(raw:String)=raw.toByteArray(Charsets.US_ASCII).joinToString(" "){"%02X".format(it.toInt()and 255)}
        line("EVENT","BT_BENCH_ISOLATED_CONFIRMED");line("EVENT","BT_BENCH_PROFILE_"+p.name);line("EVENT","SPP_CONNECTED")
        val r=CdpBluetoothBenchCheck.run(p,true,{cmd,ms->
            line("TX_ATTEMPT",hex(cmd+"\r"));line("EVENT","TX_OK")
            val rx=when(cmd){p.opening->"*256";"*606T"->"";p.closing->"*1";else->prep.getValue(cmd)}
            if(rx.isEmpty())t+=ms else line("RX",hex(rx+"\r"))
            rx
        }){event->line("EVENT",event)}
        line("END",r.outcome.name+" test")
        val log=rows.joinToString("\n")+"\n"
        val displayed=BluetoothReadingReview.rows(log)
        assertTrue(displayed.any{it.contains("35 секунд")})
        assertTrue(displayed.any{it.contains("Закрытие канала")})
        assertTrue(displayed.any{it.contains("Ошибки не запрашивались")})
        val stats=AutocomJournalStats.parse(log.lineSequence().filter{it.isNotEmpty()})!!
        assertEquals(1,AutocomJournalStats(listOf(stats),1,0,0).noEcuData)
        val wrapper="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"+log
        var emitted=0
        MiniSppArchive.read(wrapper.byteInputStream(),{}){_,_,_,_,_->emitted++}
        assertEquals(0,emitted)
        assertTrue(BluetoothReadingReview.rows(log.replace(hex(p.closing+"\r"),hex("*607\r"))).any{it.contains("не подтверждена полностью")})
    }

}
