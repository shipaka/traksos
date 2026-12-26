package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScanResultTest {
    @Test fun repeatOnlyConfiguredLineWithExactSource(){
        val reply=CdpJ1939Envelope.parseLogical("10 00 FF 6E 00 03 02")
        for(line in CdpJ1939Route.entries){
            val other=CdpJ1939Route.entries.first{it!=line}
            val a=miniScanRows(line,reply,null,false,true).single()
            val b=miniScanRows(other,reply,null,false,true).single()
            val scan=MiniScanState()
            scan.routes=listOf(line,other)
            scan.rows=listOf(a,b)
            scan.focus=a.id
            assertNull(a.repeatLine(listOf(other)))
            assertNull(a.copy(id=line.name+"/254").repeatLine(scan.routes))
            assertNull(a.copy(id=line.name+"/016").repeatLine(scan.routes))
            assertFalse(scan.beginLine(b,other))
            assertFalse(scan.beginLine(a,other))
            assertTrue(scan.beginLine(a,line))
            assertFalse(scan.beginLine(a,line))
            assertTrue(scan.rows.first().codes.isEmpty())
            assertFalse(scan.rows.first().responded)
            val neighbor=miniScanRows(line,CdpJ1939Envelope.parseLogical("00 00 FF 00 00 00 00"),null,false,true)
            scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=neighbor),null)
            assertTrue("не ответил" in scan.notice)
            assertTrue(b in scan.rows)
            assertEquals(a.id,scan.focus)
        }
    }

    @Test fun vehicleSelectionBuildsBatchWithoutPickingBlocks(){
        val brand=TruckCatalog.candidates.single{it.maker=="Mercedes-Benz"}
        val truck=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,"Actros MP3",2013,null)!!
        var batch=MiniAddressedBatch.start(truck,false)
        val ids=mutableListOf<String>()
        while(batch!=null && ids.size<10){
            ids.add(batch.current.name)
            batch=batch.finish(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,""),true).next
        }
        assertEquals(listOf("MR","BS","GS","FR","GM","INS","EAPU"),ids)
        assertNull(batch)
    }
    @Test fun recordedListsKeepLeadingZeroesAndStaySeparate(){
        val engine=AddressedFaultProfile.MR.screenCodes("*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0")
        val brakes=AddressedFaultProfile.BS.screenCodes("*6 225 43 40 66 0")
        val fr=AddressedFaultProfile.FR.screenCodes("*12 225 5 8 66 0 255 40 41 1 1 255")
        assertEquals(listOf("Код 6721","Код 6327","Код 8415","Код 2804","Код 3909"),engine)
        assertEquals(listOf("Код 4340"),brakes)
        assertEquals("Код 0508",fr.first())
    }
    @Test fun onlyCompleteListsCanBeEmpty(){
        val ok=MiniScanBlock("MR","Двигатель",emptyList(),true)
        assertEquals("Ошибок нет",ok.summary)
        assertNotEquals(ok.summary,ok.copy(complete=false).summary)
        assertNotEquals(ok.summary,ok.copy(linkOnly=true).summary)
        assertNotEquals(ok.summary,ok.copy(refused=true).summary)
    }
    @Test fun blockRetryPreservesOtherBlocksAndNewScanResets(){
        val scan=MiniScanState()
        val mr=AddressedFaultProfile.MR
        val bs=AddressedFaultProfile.BS
        scan.begin(mr,true)
        for(p in listOf(mr,bs))scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",
            blocks=listOf(MiniScanBlock(p.name,p.screenName,listOf(p.name),true))),p)
        scan.begin(mr,false)
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,""),mr)
        // The failed retry must not drop stored codes; they are explicitly historical.
        assertEquals(listOf("BS"),scan.rows.single{it.id=="BS"}.codes)
        assertEquals(listOf("MR"),scan.rows.single{it.id=="MR"}.codes)
        assertTrue(scan.rows.single{it.id=="MR"}.responded)
        assertTrue(scan.showingPrevious)
        assertTrue("предыдущего чтения" in scan.notice)
        scan.begin(mr,true)
        assertTrue(scan.rows.isEmpty())
        assertFalse(scan.showingPrevious)
        scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"new",
            blocks=listOf(MiniScanBlock(mr.name,mr.screenName,listOf("new MR"),true))),mr)
        assertEquals(listOf("new MR"),scan.rows.single().codes)
        assertFalse(scan.showingPrevious)
    }
    @Test fun validAddressedEarlyPartialSurvivesCancellationAndRejectsLateOrWrongRows(){
        val scan=MiniScanState()
        val bs=AddressedFaultProfile.BS
        val mr=AddressedFaultProfile.MR
        val prior=MiniScanBlock(bs.name,bs.screenName,listOf("previous"),true)
        val neighbor=MiniScanBlock(mr.name,mr.screenName,listOf("engine"),true)
        scan.rows=listOf(prior,neighbor)
        scan.begin(bs,false)
        val row=MiniScanBlock(bs.name,bs.screenName,listOf("Код 4340"),false)
        for(bad in listOf(row.copy(codes=emptyList()),row.copy(complete=true),row.copy(refused=true),
            row.copy(linkOnly=true),row.copy(responded=false),row.copy(id=mr.name),row.copy(title=mr.screenName),
            row.copy(faultSpns=setOf(110)),row.copy(oemReference="mixed"),row.copy(readNote="mixed"),
            row.copy(networkSystem=TruckSystem.ENGINE),row.copy(activeResult="mixed"),row.copy(storedResult="mixed"))){
            assertFalse(scan.updateAddressed(bs,bad,"bad"))
        }
        assertFalse(scan.updateAddressed(mr,row,"wrong operation"))
        for(profile in listOf(AddressedFaultProfile.SUSPENSION,AddressedFaultProfile.FM)){
            assertFalse(scan.updateAddressed(profile,row.copy(id=profile.name,title=profile.screenName),"check only"))
        }
        assertTrue(scan.updateAddressed(bs,row,"closing"))
        scan.restorePreviousIfNoResponse()
        scan.running=false
        assertFalse(scan.showingPrevious)
        assertEquals(row,scan.rows.single{it.id==bs.name})
        assertEquals(neighbor,scan.rows.single{it.id==mr.name})
        assertTrue(scan.rows.single{it.id==bs.name}.summary.contains("Неполный"))
        assertFalse(scan.updateAddressed(bs,row.copy(codes=listOf("late")),"late"))
        scan.begin(bs,false)
        assertTrue(scan.updateAddressed(bs,row,"closing"))
        scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"closed",blocks=listOf(row.copy(complete=true))),bs)
        assertTrue(scan.rows.single{it.id==bs.name}.complete)
    }

    @Test fun addressedEarlyPartialSurvivesEmptyTerminalFailureWithoutFalseSuccess(){
        val bs=AddressedFaultProfile.BS
        val mr=AddressedFaultProfile.MR
        val prior=MiniScanBlock(bs.name,bs.screenName,listOf("old"),true)
        val neighbor=MiniScanBlock(mr.name,mr.screenName,listOf("neighbor"),true)
        val fresh=MiniScanBlock(bs.name,bs.screenName,listOf("new"),false)
        for(old in listOf(false,true))for(outcome in listOf(MiniBenchOutcome.FAILED,MiniBenchOutcome.CANCELLED)){
            for(transportIssue in listOf(false,true)){
                val scan=MiniScanState()
                scan.rows=if(old)listOf(prior,neighbor) else listOf(neighbor)
                scan.begin(bs,false)
                assertTrue(scan.updateAddressed(bs,fresh,"closing"))
                scan.accept(MiniBenchResult(outcome,"timeout",transportIssue=transportIssue),bs)
                assertEquals(fresh,scan.rows.single{it.id==bs.name})
                assertEquals(neighbor,scan.rows.single{it.id==mr.name})
                assertFalse(scan.showingPrevious)
                assertFalse(scan.rows.single{it.id==bs.name}.listRead)
                assertTrue(scan.notice.isNotBlank())
                // A separate retry without a newly accepted early row cannot
                // carry evidence as fresh; use the existing historical path.
                scan.begin(bs,false)
                scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,"no reply"),bs)
                assertEquals(fresh,scan.rows.single{it.id==bs.name})
                assertTrue(scan.showingPrevious)
            }
        }
        val scan=MiniScanState()
        scan.begin(bs,true)
        assertTrue(scan.updateAddressed(bs,fresh,"closing"))
        val refused=MiniScanBlock(bs.name,bs.screenName,emptyList(),false,refused=true)
        scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_NO_ECU_DATA,"refused",addressedCleanRefusal=true,blocks=listOf(refused)),bs)
        assertEquals(refused,scan.rows.single())
    }

    @Test fun networkProgressSurvivesLaterTimeoutWithoutMixingSources(){
        val scan=MiniScanState()
        scan.begin(null,true)
        val a=CdpJ1939Route.CAN_6_14_250
        val b=CdpJ1939Route.CAN_3_11_250
        val active=CdpJ1939Envelope.parseLogical("10 00 FF 6E 00 03 02")
        val clean=CdpJ1939Envelope.parseLogical("10 00 FF 00 00 00 00")
        scan.updateNetwork(miniScanRows(a,active,null,true,false),"first")
        assertEquals(1,scan.rows.single().codes.size)
        assertFalse(scan.rows.single().listRead)
        scan.updateNetwork(miniScanRows(a,active,clean,true,true),"closed")
        scan.updateNetwork(miniScanRows(b,clean,clean,true,false),"second")
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"),null)
        assertEquals(2,scan.rows.size)
        assertTrue(scan.rows.first().listRead)
        assertFalse(scan.rows.last().listRead)
        assertFalse("Активные · нет" in scan.rows.last().summary)
        assertTrue("сохранённые результаты" in scan.notice)
        scan.running=false
        scan.updateNetwork(miniScanRows(b,clean,clean,true,true),"late")
        assertFalse(scan.rows.last().listRead)
    }

    @Test fun noDataDoesNotCreateAHealthyBlock(){
        assertTrue(miniScanRows(CdpJ1939Route.CAN_6_14_250,CdpJ1939Reply.NoData,null,false,true).isEmpty())
    }

    @Test fun summarySeparatesPartialMissingAndLinkOnly() {
        val ok=MiniScanBlock("MR","Двигатель",emptyList(),true)
        val rows=listOf(ok,ok.copy(id="BS",complete=false,codes=listOf("4340")),
            ok.copy(id="FM",linkOnly=true),ok.copy(id="INS",refused=true,responded=false))
        val summary=miniScanSummary(rows,listOf(AddressedFaultProfile.GS,AddressedFaultProfile.MR))
        assertEquals("Блоков прочитано · 1\nНайдено ошибок · 1\nНе удалось прочитать полностью · 2\nНе проверено · 1",summary)
        assertEquals("Блоков прочитано · 0",miniScanSummary(emptyList(),emptyList()))
    }

    @Test fun optionalAddressesAreSeparate(){
        val rows=listOf(MiniScanBlock("S6_00","EMS",emptyList(),true),
            MiniScanBlock("S6_03","ЭБУ 03",emptyList(),false,responded=false))
        assertEquals("Блоков прочитано · 1\nАдресов без идентификации · 1",miniScanSummary(rows,emptyList()))
    }

    @Test fun onlyOfferActionsWithAnExactProfile(){
        val brand=TruckCatalog.candidates.single{it.maker=="Mercedes-Benz"}
        fun choices(year:Int)=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,"Actros MP3",year,null)!!.clientBlocks()
        assertTrue(choices(2008).isEmpty())
        assertEquals(7,choices(2012).count{it.profile?.canReadList==true})
        assertEquals(7,choices(2013).count{it.profile?.canReadList==true})
        assertTrue(choices(2013).all{it.profile!=null})
        assertEquals(9,choices(2013).map{it.profile!!.screenName}.distinct().size)
    }

    @Test fun parametersUseOnlyTheRespondingApprovedRoute(){
        val line=CdpJ1939Route.CAN_6_14_250
        val row=MiniScanBlock(line.name+"/0","Двигатель",emptyList(),true,networkSystem=TruckSystem.ENGINE)
        assertEquals(line,row.parameterRoute(CdpJ1939Route.entries))
        assertNull(row.parameterRoute(CdpJ1939Route.entries-line))
        assertNull(row.copy(responded=false).parameterRoute(listOf(line)))
    }

    @Test fun parameterSnapshotCannotReplaceMachineFaults(){
        val line=CdpJ1939Route.CAN_6_14_250
        val engine=MiniScanBlock(line.name+"/0","Двигатель",listOf("SPN 1"),true,networkSystem=TruckSystem.ENGINE)
        val other=engine.copy(id="other/3",networkSystem=TruckSystem.TRANSMISSION)
        val initial=listOf(engine,other)
        val scan=MiniScanState().apply {
            rows=initial
            focus=engine.id
            started=true
            routes=listOf(line)
        }
        assertEquals("HD_ORIGIN_"+line.name+"_SA_0",scan.parameterOrigin(TruckSystem.ENGINE,line))
        assertNull(scan.parameterOrigin(TruckSystem.BRAKES,line))
        scan.beginParameters()
        assertEquals(initial,scan.rows)
        scan.acceptParameters(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"OK",blocks=listOf(engine.copy(codes=emptyList()))),"A")
        assertEquals("AOK",scan.parameterReport)
        assertEquals(initial,scan.rows)
        scan.beginParameters()
        assertTrue(scan.parameterReport.isEmpty())
        scan.acceptParameters(MiniBenchResult(MiniBenchOutcome.FAILED,"Interrupted",transportIssue=true),"B")
        assertEquals(initial,scan.rows)
        assertTrue(scan.notice.isNotBlank())
        assertEquals(engine.id,scan.focus)
        scan.routes=emptyList()
        assertNull(scan.parameterOrigin(TruckSystem.ENGINE,line))
        scan.begin(null,true)
        assertTrue(scan.rows.isEmpty())
        assertTrue(scan.parameterReport.isEmpty())
    }
}
