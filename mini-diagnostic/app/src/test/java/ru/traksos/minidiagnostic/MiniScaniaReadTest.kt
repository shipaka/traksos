package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScaniaReadTest {
    private class Port:ScaniaS6.Link {
        var address=""
        var closeFailure=""
        var identityRefusal=""
        var identityNoData=""
        var disconnect=""
        var noCodes=false
        val replies=mutableMapOf<String,String>()
        val identities=mutableMapOf<String,String>()
        val opened=mutableListOf<String>()
        val requested=mutableListOf<String>()
        override fun ask(cmd:String):String=when{
            cmd.startsWith("*66A_") -> {
                check(address.isEmpty())
                address=cmd.substring(15,17)
                opened.add(address)
                "*256"
            }
            cmd=="*203" -> if(address.isEmpty())"*0 2400" else "*1 2400"
            cmd=="*20A" -> "*CDP+"
            cmd=="*200" -> "*123456"
            cmd=="*201" -> "*3201"
            cmd=="*60b" -> "*128"
            cmd=="*60bc" -> "*121"
            cmd=="*608_1A_80" -> when(address){
                identityRefusal -> "*! 0x02"
                identityNoData -> "*255"
                disconnect -> throw java.io.IOException()
                else -> identities[address] ?: "*90 128 65 66 67 68"
            }
            cmd=="*608_17_FF_FF" -> {
                requested.add(address)
                replies[address] ?: if(noCodes)"*87 0" else "*87 1 16 10 231 1 32 9 10 12 88 41"
            }
            cmd=="*607" -> if(address==closeFailure)"*!" else {address="";"*1"}
            else -> error(cmd)
        }
    }

    @Test fun missingCloseNeverConfirmsAnEmptyListAndKeepsPriorResults(){
        for(empty in listOf(false,true)){
            val events=mutableListOf<String>()
            val port=Port().apply{noCodes=empty;closeFailure="0B"}
            val scan=MiniScanState()
            scan.begin(null,true)
            val reply=MiniScaniaRead.read(null,port,{events.add(it)},scan::updateScania)
            assertEquals(MiniBenchOutcome.FAILED,reply.outcome)
            assertEquals(listOf("00","0B"),port.opened)
            assertEquals(reply.blocks,scan.rows)
            assertTrue(scan.rows.first().complete)
            val last=scan.rows.last()
            assertFalse(last.complete)
            assertFalse("Ошибок нет" in last.summary)
            assertFalse("S6_0B_ZERO_DTC" in events)
            if(empty)assertTrue("S6_00_ZERO_DTC" in events)
            else assertEquals(listOf("Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29"),last.codes)
            scan.accept(reply,null)
            assertEquals(reply.blocks,scan.rows)
        }
    }

    @Test fun disconnectShowsCurrentAddressAndNoFurtherRequests(){
        val scan=MiniScanState()
        scan.begin(null,true)
        val port=Port().apply{disconnect="17"}
        val result=MiniScaniaRead.read(null,port,{},scan::updateScania)
        assertEquals(listOf("00","0B"),port.requested)
        assertEquals(2,scan.rows.count{it.complete})
        assertFalse(scan.rows.last().responded)
        assertEquals("S6_17",scan.rows.last().id)
        assertTrue("Не опрашивались · 24" in result.message)
        scan.running=false
        scan.updateScania(MiniScanBlock("S6_17","ЭБУ",emptyList(),true),"late")
        assertFalse(scan.rows.last().complete)
    }

    @Test fun rejectedIdentityIsLocalAndRetryPreservesOtherRows(){
        val scan=MiniScanState()
        scan.begin(null,true)
        val port=Port().apply{identityRefusal="00"}
        val all=MiniScaniaRead.read(null,port,{},scan::updateScania)
        assertEquals(27,all.blocks.size)
        assertFalse("00" in port.requested)
        assertEquals(26,port.requested.size)
        assertFalse(all.blocks.first().complete)
        assertTrue(all.blocks.last().complete)
        scan.accept(all,null)
        scan.running=false
        scan.beginScania("00")
        val single=Port()
        val retry=MiniScaniaRead.read("00",single,{},scan::updateScania)
        scan.accept(retry,null)
        assertEquals(listOf("00"),single.opened)
        assertEquals(27,scan.rows.count{it.complete})
        assertEquals(27,scan.rows.distinctBy{it.id}.size)
    }

    @Test fun scopedNoDataRestoresHistoricalTargetEvenWhenOtherBlocksResponded(){
        val scan=MiniScanState()
        scan.beginScania(null)
        val initial=MiniScaniaRead.read(null,Port(),{},scan::updateScania)
        scan.accept(initial,null)
        scan.running=false
        val old=scan.rows
        assertEquals(27,old.count{it.responded})
        scan.beginScania("00")
        assertFalse(scan.rows.single{it.id=="S6_00"}.responded)
        assertTrue(scan.rows.filterNot{it.id=="S6_00"}.all{it.responded})
        val noData=Port().apply{identityNoData="00"}
        val result=MiniScaniaRead.read("00",noData,{},scan::updateScania)
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,result.outcome)
        assertEquals(listOf("00"),noData.opened)
        assertTrue(noData.requested.isEmpty())
        assertFalse(result.blocks.single().responded)
        assertFalse("Ошибок нет" in result.blocks.single().summary)
        scan.accept(result,null)
        assertEquals(old,scan.rows)
        assertTrue(scan.showingPrevious)
        assertTrue("предыдущего чтения" in scan.notice)
    }

    @Test fun freshClosedZeroAndFreshPartialNeverRestoreOldCode(){
        val scan=MiniScanState()
        val previous=MiniScanBlock("S6_00","Двигатель",listOf("Код 4106"),true)
        val neighbor=MiniScanBlock("S6_0B","Тормоза",listOf("Код 123"),true)
        scan.rows=listOf(previous,neighbor)
        scan.beginScania("00")
        val empty=Port().apply{noCodes=true}
        val fresh=MiniScaniaRead.read("00",empty,{},scan::updateScania)
        scan.accept(fresh,null)
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,fresh.outcome)
        assertEquals("Ошибок нет",scan.rows.single{it.id=="S6_00"}.summary)
        assertFalse(scan.showingPrevious)
        assertEquals(neighbor,scan.rows.single{it.id=="S6_0B"})
        scan.running=false
        scan.beginScania("00")
        val partial=Port().apply{
            closeFailure="00"
            replies["00"]="*87 1 2 64 1 2 3 4 5 6 7 8"
        }
        val response=MiniScaniaRead.read("00",partial,{},scan::updateScania)
        scan.accept(response,null)
        assertEquals(MiniBenchOutcome.FAILED,response.outcome)
        val target=scan.rows.single{it.id=="S6_00"}
        assertTrue(target.responded)
        assertFalse(target.complete)
        assertTrue(target.codes.single().startsWith("Код 576"))
        assertFalse("Ошибок нет" in target.summary)
        assertFalse(scan.showingPrevious)
        assertEquals(neighbor,scan.rows.single{it.id=="S6_0B"})
    }

    @Test fun cancellationRestoresOnlyWhenPriorTargetAndFullScanResets(){
        val scan=MiniScanState()
        val prior=MiniScanBlock("S6_00","EMS",listOf("Код 4106"),true)
        val other=MiniScanBlock("S6_0B","EBS",listOf("Код 123"),true)
        scan.rows=listOf(prior,other)
        scan.beginScania("00")
        scan.restorePreviousIfNoResponse()
        assertTrue(scan.showingPrevious)
        assertEquals(listOf(prior,other),scan.rows)
        scan.running=false
        scan.beginScania(null)
        assertTrue(scan.rows.isEmpty())
        assertFalse(scan.showingPrevious)
        scan.running=false
        scan.rows=listOf(other)
        scan.beginScania("00")
        scan.restorePreviousIfNoResponse()
        assertFalse(scan.showingPrevious)
        assertFalse(scan.rows.single{it.id=="S6_00"}.responded)
        val before=scan.rows
        assertThrows(IllegalArgumentException::class.java){scan.beginScania("FF")}
        assertEquals(before,scan.rows)
    }

    @Test fun wholeVehicleKeepsRecordsLocalWithoutAdditionalRequests(){
        val port=Port().apply{
            noCodes=true
            replies["00"]="*87 2 16 10 231 1 32 9 10 12 88 41 16 12 231 1 32 9 10 12 88 41"
            identityRefusal="0B"
            replies["17"]="*87 1 2 64 1 2 3 4 5 6 7 8"
            replies["30"]="*87 1 2 64 1 2 3 4 5 6 7"
            replies["27"]="*87 1 2 169 255 0 0 0 0 0 0 0"
        }
        val events=mutableListOf<String>()
        val report=MiniScaniaRead.read(null,port,{events.add(it)}){_,_->}
        val byId=report.blocks.associateBy{it.id}
        assertEquals(27,byId.size)
        assertEquals(port.opened.filterNot{it=="0B"},port.requested)
        assertEquals(listOf("Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29",
            "Код 4108\nЗапись HEX 10 0C E7 01 20 09 0A 0C 58 29"),byId.getValue("S6_00").codes)
        for(id in listOf("S6_0B","S6_30")){
            val row=byId.getValue(id)
            assertFalse(row.complete)
            assertTrue(row.codes.isEmpty())
            assertFalse(id+"_ZERO_DTC" in events)
        }
        assertEquals("Код 576\nЗапись HEX 02 40 01 02 03 04 05 06 07 08",byId.getValue("S6_17").codes.single())
        assertTrue(byId.getValue("S6_2F").complete)
        assertTrue(byId.getValue("S6_2F").codes.isEmpty())
        assertTrue("S6_2F_ZERO_DTC" in events)
        assertTrue("S6_00_DTC_4108" in events)
        assertTrue("S6_27_DTC_681" in events)
        assertEquals("Код 681\nЗапись HEX 02 A9 FF 00 00 00 00 00 00 00",byId.getValue("S6_27").codes.single())
        assertTrue("S6_PARTIAL" in events)
    }
    @Test fun liveScopedReferenceRequiresMatchingCloseAndRawCodeSurvivesDisconnect(){
        val b=ByteArray(360){32}
        listOf(121 to "EMS S6",129 to "DC1224 ",179 to "HPI ").forEach{(offset,value)->value.toByteArray(Charsets.US_ASCII).copyInto(b,offset)}
        val identity="*90 128 "+b.joinToString(" "){(it.toInt() and 255).toString()}
        val response="*87 1 34 0 1 2 3 4 5 6 7 8"
        for(closed in listOf(false,true)){
            val port=Port().apply{
                identities["00"]=identity
                replies["00"]=response
                if(!closed)closeFailure="00"
            }
            val observations=mutableListOf<MiniScanBlock>()
            val events=mutableListOf<String>()
            val r=MiniScaniaRead.read("00",port,{events.add(it)}){row,_->observations.add(row)}
            assertEquals(if(closed)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,r.outcome)
            val row=r.blocks.single()
            assertTrue(row.responded)
            assertEquals(closed,row.complete)
            assertTrue(row.codes.single().startsWith("Код 8704"))
            assertTrue(row.codes.single().contains("Запись HEX 22 00 01 02 03 04 05 06 07 08"))
            assertTrue(observations.any{!it.complete && it.codes.isNotEmpty()})
            assertTrue("No update before matching close can carry scoped interpretation",
                observations.none{!it.complete && it.oemReference!=null})
            if(closed){
                assertNotNull(row.oemReference)
                assertTrue(MiniScaniaFaultReference.ambiguous(row.oemReference,row.codes.single()))
                val shown=miniOemCodeDisplay(row.codes.single(),row.oemReference)
                assertTrue(shown.contains("Неоднозначная расшифровка"))
                assertTrue(shown.contains("Активность ошибки не установлена"))
                // Even if the local Bluetooth socket could not be closed
                // afterward, the earlier ECU close is still observed.
                assertEquals(row.oemReference,r.transportFinalized(false).blocks.single().oemReference)
            }else{
                assertNull(row.oemReference)
                val shown=miniOemCodeDisplay(row.codes.single(),row.oemReference)
                assertTrue(shown.contains("Код 8704"))
                assertTrue(shown.contains("Расшифровка отсутствует"))
                assertFalse(shown.contains("Неоднозначная расшифровка"))
                assertFalse(row.summary.contains("Ошибок нет"))
                assertFalse(events.contains("S6_00_ZERO_DTC"))
            }
        }
    }

    @Test fun listDisconnectKeepsIdentityWithoutClaimingZeroOrStartingNextAddress(){
        for(only in listOf(null,"0B")){
            val port=Port()
            val events=mutableListOf<String>()
            val updates=mutableListOf<MiniScanBlock>()
            val result=MiniScaniaRead.read(only,{cmd->
                if(port.address=="0B" && cmd=="*608_17_FF_FF")throw java.io.IOException()
                port.ask(cmd)
            },{events.add(it)}){row,_->updates.add(row)}
            val last=result.blocks.last()
            assertEquals(last,updates.last())
            assertTrue(last.responded)
            assertFalse(last.complete)
            assertTrue(last.codes.isEmpty())
            assertTrue("ответил на идентификацию" in last.summary)
            assertTrue("S6_0B_IDENTITY_ONLY" in events)
            assertTrue("S6_0B_STOP_AT_LIST" in events)
            assertFalse("S6_0B_ZERO_DTC" in events)
            assertEquals(if(only==null)listOf("00","0B") else listOf("0B"),port.opened)
            val skipped=events.filter{it.startsWith("S6_NOT_STARTED_")}
                .flatMap{it.removePrefix("S6_NOT_STARTED_").split('_')}
            assertEquals(if(only==null)ScaniaS6.addresses().drop(2) else emptyList<String>(),skipped)
            assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        }
    }

    @Test fun missingFirstIdentityAndFailedCloseHaveDifferentEvidence(){
        val events=mutableListOf<String>()
        val first=MiniScaniaRead.read("17",Port().apply{disconnect="17"},{events.add(it)}){_,_->}
        assertFalse(first.blocks.single().responded)
        assertTrue("S6_17_STOP_AT_IDENTITY" in events)
        events.clear()
        val end=MiniScaniaRead.read("17",Port().apply{closeFailure="17"},{events.add(it)}){_,_->}
        assertTrue(end.blocks.single().codes.isNotEmpty())
        assertFalse(end.blocks.single().complete)
        assertTrue("S6_17_STOP_AT_CLOSE" in events)
        assertFalse("S6_17_IDENTITY_ONLY" in events)
    }

    @Test fun cancellationKeepsFreshIdentityBeforeRepeatStatusOrListCanReturn(){
        for(stage in listOf("REPEAT_ID","STATUS","LIST")){
            val scan=MiniScanState()
            val old=MiniScanBlock("S6_00","Двигатель",listOf("Код 4106"),true)
            scan.rows=listOf(old)
            scan.beginScania("00")
            val port=Port()
            val events=mutableListOf<String>()
            var identities=0
            var cancelled=false
            val result=MiniScaniaRead.read("00",{cmd->
                val stop=when(stage){
                    "REPEAT_ID" -> cmd=="*608_1A_80" && identities>0
                    "STATUS" -> cmd=="*203" && port.address=="00"
                    else -> cmd=="*608_17_FF_FF"
                }
                if(stop){
                    val fresh=scan.rows.single()
                    assertTrue("Identity must be visible before waiting for $stage",fresh.responded)
                    assertFalse(fresh.complete)
                    assertTrue(fresh.codes.isEmpty())
                    assertNull(fresh.oemReference)
                    assertFalse("Ошибок нет" in fresh.summary)
                    scan.restorePreviousIfNoResponse()
                    scan.running=false
                    cancelled=true
                    throw java.io.IOException("synthetic user cancellation")
                }
                port.ask(cmd).also{if(cmd=="*608_1A_80")identities++}
            },{events.add(it)},scan::updateScania)
            assertTrue(cancelled)
            assertEquals(MiniBenchOutcome.FAILED,result.outcome)
            assertFalse(scan.showingPrevious)
            assertTrue(scan.rows.single().responded)
            assertFalse(scan.rows.single().complete)
            assertTrue(scan.rows.single().codes.isEmpty())
            assertTrue("ещё не получен" in scan.rows.single().summary)
            assertEquals(listOf("00"),port.opened)
            assertTrue(port.requested.isEmpty())
            assertEquals(1,events.count{it=="S6_00_IDENTITY_RECEIVED"})
            assertFalse("S6_00_ZERO_DTC" in events)
            assertFalse(events.any{it.startsWith("S6_NOT_STARTED_")})
        }
    }

    @Test fun invalidFirstIdentityNeverPublishesAnEcuResponse(){
        for(identity in listOf("*255","*! 0x02","*90 128 0 0 0 0",
            "*90 128 255 255 255 255","*90 128 65 66 67","*90 128 65 66 X 68")){
            val port=Port().apply{identities["00"]=identity}
            val events=mutableListOf<String>()
            val updates=mutableListOf<MiniScanBlock>()
            val result=MiniScaniaRead.read("00",port,{events.add(it)}){row,_->updates.add(row)}
            assertTrue(updates.none{it.responded || it.complete || it.codes.isNotEmpty() || it.oemReference!=null})
            assertFalse(result.blocks.single().responded)
            assertTrue(port.requested.isEmpty())
            assertFalse(events.any{it.endsWith("_IDENTITY_RECEIVED") || it.endsWith("_ZERO_DTC")})
        }
    }

    @Test fun interruptionNamesExpectedSystemsWithoutPromotingCatalogHints(){
        val port=Port().apply{disconnect="0B"}
        val notes=mutableListOf<String>()
        val result=MiniScaniaRead.read(null,port,{}){_,note->notes.add(note)}
        assertTrue(notes.any{it.startsWith("Адрес 2/27 · Подключение · Тормоза EBS · 0B")})
        assertTrue("Тормоза EBS · 0B · идентификация" in result.message)
        assertTrue("Не опрашивались · 25" in result.message)
        assertTrue(ScaniaS6.candidateTitle("03") in result.message)
        val pending=result.blocks.single{it.id=="S6_0B"}
        assertEquals("ЭБУ 0B",pending.title)
        assertFalse(pending.responded)
        assertNull(pending.oemReference)
    }
}
