package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniBlockPresentationTest {
    // Synthetic codes only. The distribution matches the documented v11 field read.
    private fun sampleRows():List<MiniScanBlock> {
        val counts=mapOf("00" to 9,"0B" to 13,"17" to 2,"2F" to 1,
            "30" to 0,"1E" to 5,"27" to 3,"19" to 6)
        return ScaniaS6.addresses().map{address->
            val n=counts[address]
            if(n==null)MiniScanBlock("S6_"+address,"ЭБУ "+address,emptyList(),false,
                readNote=CdpReadObservation.NO_DATA.label)
            else MiniScanBlock("S6_"+address,"Ответ "+address,List(n){"Код "+(it+1)},true)
        }
    }

    @Test fun fieldShapeCountsOnlyConfirmedListsAndKeepsNoDataDistinct(){
        val plan=miniScaniaPlan()
        assertEquals(27,plan.distinctBy{it.first}.size)
        assertEquals(ScaniaS6.addresses(),plan.map{it.first.removePrefix("S6_")})
        val board=miniBlockBoard(sampleRows(),plan,null,false,false)
        assertEquals("Результаты опроса",board.title)
        assertEquals(27,board.plannedCount)
        assertEquals(8,board.answered)
        assertEquals(8,board.read)
        assertEquals(39,board.codes)
        assertEquals(8,board.items.count(MiniBlockFilter.ALL::includes))
        assertEquals(7,board.items.count(MiniBlockFilter.CODES::includes))
        assertTrue(board.items.take(7).all{it.phase==MiniBlockPhase.FAULTS})
        val empty=board.items.single{it.phase==MiniBlockPhase.CLEAR}
        assertEquals("S6_30",empty.id)
        assertFalse(empty.catalog)
        assertFalse(board.items.any(MiniBlockFilter.MISSING::includes))
        val missing=board.items.filter(MiniBlockFilter.OPTIONS::includes)
        assertEquals(19,missing.size)
        assertTrue(missing.all{it.catalog && it.phase==MiniBlockPhase.NO_DATA && !it.hasCodes})
        assertEquals("Ответ 19",board.items.single{it.id=="S6_19"}.title)
    }

    @Test fun pendingAndSkippedAddressesAreNotFailedReads(){
        val plan=miniScaniaPlan()
        val rows=sampleRows().take(1)
        val active=miniBlockBoard(rows,plan,"S6_0B",true,false)
        assertEquals(plan.map{it.first},active.items.map{it.id})
        assertEquals("Идёт опрос",active.title)
        assertEquals(active.items[1].title,active.current)
        assertEquals(MiniBlockPhase.READING,active.items[1].phase)
        assertEquals(25,active.items.count{it.phase==MiniBlockPhase.WAITING})
        assertTrue(active.items.drop(1).all{it.catalog && it.block==null && !it.noAnswer})
        val stopped=miniBlockBoard(rows,plan,"S6_0B",false,false)
        assertNull(stopped.current)
        assertEquals(26,stopped.items.count{it.phase==MiniBlockPhase.SKIPPED})
        assertFalse(stopped.items.any(MiniBlockFilter.MISSING::includes))
        assertEquals(1,stopped.read)
        assertEquals(9,stopped.codes)
    }

    @Test fun onlyConfirmedListsCanShowNoFaults(){
        val empty=MiniScanBlock("MR","Двигатель",emptyList(),true)
        val pending=MiniScanBlock("S6_00","ЭБУ 00",emptyList(),false)
        fun phase(row:MiniScanBlock)=miniBlockPhase(row,false,false)
        assertEquals(MiniBlockPhase.CLEAR,phase(empty))
        assertEquals(MiniBlockPhase.REFUSED,phase(empty.copy(refused=true)))
        assertEquals(MiniBlockPhase.REFUSED,phase(pending.copy(title="ЭБУ 00 · отказ открытия")))
        assertEquals(MiniBlockPhase.LINK,phase(empty.copy(linkOnly=true)))
        assertEquals(MiniBlockPhase.INCOMPLETE,phase(empty.copy(complete=false)))
        assertEquals(MiniBlockPhase.UNCONFIRMED,phase(pending))
        assertEquals(MiniBlockPhase.READING,miniBlockPhase(pending,true,true))
        val noData=pending.copy(readNote=CdpReadObservation.NO_DATA.label)
        assertEquals(MiniBlockPhase.NO_DATA,miniBlockPhase(noData,true,true))
        assertEquals(MiniBlockPhase.INCOMPLETE,phase(noData.copy(responded=true)))
        val board=miniBlockBoard(listOf(empty.copy(refused=true),pending),emptyList(),null,false,false)
        assertEquals(0,board.read)
        assertEquals(0,board.answered)
        assertEquals("S6_00",board.items.single(MiniBlockFilter.MISSING::includes).id)
    }

    @Test fun partialRecordsAreRetainedWithoutPromotingTheList(){
        val partial=MiniScanBlock("BS","Тормоза",listOf("Код 0001"),false)
        val board=miniBlockBoard(listOf(partial),emptyList(),null,false,false)
        assertEquals(1,board.answered)
        assertEquals(0,board.read)
        assertEquals(1,board.codes)
        assertEquals(MiniBlockPhase.INCOMPLETE,board.items.single().phase)
        assertTrue(MiniBlockFilter.CODES.includes(board.items.single()))
        assertFalse(MiniBlockFilter.MISSING.includes(board.items.single()))
    }

    @Test fun aTargetedRetryDoesNotCountPreviousResponsesAsFresh(){
        val rows=sampleRows().take(2)
        val old=setOf(rows.first().id)
        val target=rows.last()
        val plan=listOf(target.id to target.title)
        val fresh=miniBlockBoard(rows,plan,null,false,false,oldIds=old)
        assertEquals(target.id,fresh.items.first().id)
        assertTrue(fresh.items.last().earlier)
        assertEquals(1,fresh.plannedCount)
        assertEquals(1,fresh.read)
        assertEquals(1,fresh.answered)
        assertEquals(13,fresh.codes)
        val past=miniBlockBoard(rows,miniScaniaPlan(),target.id,false,true)
        assertNull(past.current)
        assertEquals("Предыдущее чтение",past.title)
        assertTrue(past.items.all{it.earlier})
        assertEquals(22,past.codes)
    }

    @Test fun scaniaStartsWithOnlyAPlanAndRestoresPreviousEvidenceOnFailedRetry(){
        val scan=MiniScanState()
        scan.filterState.value=MiniBlockFilter.MISSING
        scan.beginScania(null)
        assertEquals(MiniBlockFilter.ALL,scan.filterState.value)
        val truckPlan=miniScaniaPlan().filterNot{it.first=="S6_21"}
        assertEquals(truckPlan,scan.blockPlan)
        assertEquals(26,scan.blockPlan.size)
        assertEquals("S6_00",scan.currentId)
        assertTrue(scan.rows.isEmpty())
        assertTrue(scan.oldIds.isEmpty())
        val rows=sampleRows().filterNot{it.id=="S6_21"}
        scan.updateScania(rows.first(),"")
        assertEquals("S6_00",scan.currentId)
        scan.updateScania(rows[1].copy(codes=emptyList(),complete=false,responded=false),"")
        assertEquals("S6_0B",scan.currentId)
        rows.drop(1).forEach{scan.updateScania(it,"")}
        scan.running=false
        scan.filterState.value=MiniBlockFilter.CODES
        scan.beginScania("0B")
        assertEquals(MiniBlockFilter.ALL,scan.filterState.value)
        assertEquals("S6_0B",scan.blockPlan.single().first)
        assertEquals("S6_0B",scan.currentId)
        assertEquals(rows.map{it.id}.toSet()-"S6_0B",scan.oldIds)
        val retry=miniBlockBoard(scan.rows,scan.blockPlan,scan.currentId,true,false,oldIds=scan.oldIds)
        assertEquals(0,retry.codes)
        assertEquals(0,retry.answered)
        assertEquals(MiniBlockPhase.READING,retry.items.single{!it.earlier}.phase)
        scan.restorePreviousIfNoResponse()
        assertTrue(scan.showingPrevious)
        assertEquals(rows,scan.rows)
        assertEquals(truckPlan,scan.blockPlan)
        assertNull(scan.currentId)
    }

    @Test fun resultDialogDoesNotFallBackToOemDataForADifferentSaeAttempt(){
        val scan=MiniScanState()
        scan.beginScania(null)
        scan.displaySession=7L
        scan.updateScania(sampleRows().first(),"")
        assertEquals(scan.rows,scan.resultBlocks(true,null,7L)?.rows)
        assertNull(scan.resultBlocks(false,null,7L))
        assertNull(scan.resultBlocks(true,null,8L))
        val sae=MiniScanBlock(CdpJ1939Route.entries.first().name+"/0","Двигатель",emptyList(),true)
        scan.selectedView=MiniSelectedBlockView(8L,listOf(sae))
        assertNull(scan.resultBlocks(true,null,7L))
        assertNull(scan.resultBlocks(true,8L,7L))
        assertNull(scan.resultBlocks(false,8L,8L))
        assertEquals(listOf(sae),scan.resultBlocks(true,8L,8L)?.rows)
        scan.retainAsPrevious("Смена адаптера")
        assertTrue(scan.resultBlocks(true,8L,8L)?.previous==true)
        scan.clearDisplaySession()
        assertNull(scan.resultBlocks(true,8L,8L))
        assertNull(scan.resultBlocks(true,null,7L))
    }

    @Test fun selectedSaeIsBoundToOneSessionAndKeepsDistinctNetworks(){
        val routes=CdpJ1939Route.entries.take(2)
        val a=MiniScanBlock(routes.first().name+"/0","Двигатель",listOf("Код 1"),false,
            networkSystem=TruckSystem.ENGINE,activeResult="1",storedResult="нет ответа")
        val b=a.copy(id=routes.last().name+"/0",codes=emptyList(),complete=true,
            activeResult="нет",storedResult=null)
        val seed=MiniSelectedBlockView(11L).merge(listOf(a,b))
        val updated=a.copy(complete=true,storedResult="нет")
        val view=seed.merge(listOf(updated))
        assertEquals(listOf(a,b),seed.rows)
        assertEquals(listOf(updated,b),view.visible(true,11L,11L))
        assertTrue(view.visible(false,11L,11L).isEmpty())
        assertTrue(view.visible(true,null,11L).isEmpty())
        assertTrue(view.visible(true,10L,11L).isEmpty())
        assertTrue(view.visible(true,11L,12L).isEmpty())
        assertTrue(view.copy(session=0L).visible(true,0L,0L).isEmpty())
        val lost=view.merge(emptyList(),transportIssue=true)
        val board=miniBlockBoard(lost.rows,emptyList(),null,false,false)
        assertEquals(2,board.items.map{it.title}.distinct().size)
        assertEquals(0,board.plannedCount)
        assertEquals(0,board.read)
        assertEquals(1,board.codes)
        assertTrue(board.items.all{it.phase==MiniBlockPhase.INCOMPLETE})
    }

    @Test fun adapterLabelRespectsHealthAndNeverInfersALiveLinkFromHistory(){
        val open=MiniConnectionUi("Autocom","Bluetooth подключён","ЭБУ: не подключён","",
            MiniConnectionTone.OPEN,bluetoothHealth=MiniBluetoothHealth.READY)
        assertEquals("Подключён",miniBlockLinkText(open))
        assertEquals("Подключён",miniBlockLinkText(open.copy(retainedLink=true)))
        assertEquals("Не подключён",miniBlockLinkText(open.copy(historical=true)))
        assertEquals("Подключение…",miniBlockLinkText(open.copy(tone=MiniConnectionTone.WORKING)))
        assertEquals("Не подключён",miniBlockLinkText(open.copy(tone=MiniConnectionTone.ERROR)))
        assertEquals("Демо · без связи",miniBlockLinkText(open.copy(ecu="ЭБУ: нет связи · ДЕМО")))
        assertEquals("Связь не проверена",miniBlockLinkText(null))
        for(health in MiniBluetoothHealth.entries){
            val ui=open.copy(bluetoothHealth=health,retainedLink=true)
            if(health!=MiniBluetoothHealth.READY)assertNotEquals("Подключён",miniBlockLinkText(ui))
            assertEquals("Отключение не подтверждено",miniBlockLinkText(ui.copy(transportBlocked=true)))
        }
    }

    @Test fun failedNetworkReadWarnsEvenIfOneEcuReturnedACompleteList(){
        val e=MiniScanBlock("CAN/0","Двигатель",emptyList(),true,activeResult="нет",storedResult="нет")
        val response=MiniBenchResult(MiniBenchOutcome.FAILED,"",blocks=listOf(e))
        val one=MiniSelectedBlockView(11L).finish(response)
        assertTrue(one.notice.contains("не завершён"))
        assertTrue(one.rows.single().listRead)
        val disconnected=one.finish(response.copy(transportIssue=true,journalIssue=true))
        assertTrue(disconnected.notice.contains("журнал"))
        assertFalse(disconnected.rows.single().listRead)
        assertNotEquals("нет",disconnected.rows.single().activeResult)
        assertNotEquals("нет",disconnected.rows.single().storedResult)
        assertEquals("3",e.copy(activeResult="3").interruptedList().activeResult)
        val incomplete=miniBlockBoard(listOf(e,e.copy(id="CAN/1",complete=false)),emptyList(),null,false,false)
        assertEquals(2,incomplete.total)
        assertEquals(1,incomplete.read)
    }

    @Test fun explicitRefusalIsNotReplacedByOldCleanList(){
        val scan=MiniScanState()
        scan.rows=listOf(MiniScanBlock("S6_00","Двигатель",emptyList(),true))
        scan.beginScania("00")
        val refusal=MiniScanBlock("S6_00","ЭБУ 00 · отказ открытия",emptyList(),false)
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,"",blocks=listOf(refusal)),null)
        assertFalse(scan.showingPrevious)
        assertEquals(MiniBlockPhase.REFUSED,miniBlockPhase(scan.rows.single(),false,false))
    }

    @Test fun addressedResultBelongsOnlyToSameVehicleAndOemIndex(){
        val brand=TruckCatalog.candidates.single{it.maker=="Mercedes-Benz"}
        val truck=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,"Actros MP3",2013,null)!!
        val scan=MiniScanState()
        val profile=truck.addressedProfiles().first()
        scan.begin(profile,false)
        val attempt=truck.forSystem(profile.catalogSystem)
        val oem=MiniReadBranch.OEM
        assertTrue(scan.sameOemBlock(truck,attempt,"1","1",oem,oem,false))
        assertFalse(scan.sameOemBlock(truck,attempt,"2","1",oem,oem,false))
        assertFalse(scan.sameOemBlock(truck,attempt,"1","1",oem,MiniReadBranch.NETWORK,false))
        assertFalse(scan.sameOemBlock(truck,attempt,"1","1",oem,oem,true))
        scan.blockPlan=emptyList()
        assertFalse(scan.sameOemBlock(truck,attempt,"1","1",oem,oem,false))
    }

    @Test fun ownBlockAndOccurrenceArePartOfTheFaultIdentity(){
        val engine=MiniScanBlock("S6_00","Двигатель",listOf("Код 4106\nЗапись HEX 11","Код 4106\nЗапись HEX 22"),true,
            oemReference=MiniScaniaFaultReference.ems)
        val first=miniDriverFault(engine,0)!!
        val second=miniDriverFault(engine,1)!!
        assertEquals(first.code,second.code)
        assertTrue(second.description.contains("NOx"))
        assertTrue(second.technical.endsWith("22"))
        assertEquals(1,second.index)
        assertEquals("S6_00",first.blockId)
        assertTrue(first.referenceOnly)
        assertNull(miniDriverFault(engine,-1))
        assertNull(miniDriverFault(engine,2))
        val wrong=miniDriverFault(engine.copy(id="S6_0B"),0)!!
        assertFalse(wrong.technical.contains("NOx"))
        assertFalse(wrong.referenceOnly)
        val noIdentity=miniDriverFault(engine.copy(oemReference=null),1)!!
        assertTrue(noIdentity.description.contains("нет точной расшифровки"))
    }

    @Test fun matchingScopeIsRequiredForEveryFieldRecord(){
        val scopes=mapOf("00" to MiniScaniaFaultReference.ems,"0B" to MiniScaniaFaultReference.bms,
            "17" to MiniScaniaFaultReference.icl,"1E" to MiniScaniaFaultReference.cuv,"2F" to MiniScaniaFaultReference.ecas,
            "19" to MiniScaniaFaultReference.acc,"27" to MiniScaniaFaultReference.coo)
        val examples=mapOf("00" to listOf(5657,5635,4106,4108,4114,4124,8704,4144,8263),
            "0B" to listOf(21524,31431,31253,30919,30741,14358,31252,21525,2790,3087,3088,65513,2788),
            "17" to listOf(1794,4208),"2F" to listOf(306),"1E" to listOf(23,101,122,65495,3),
            "27" to listOf(689,65424,801),"19" to listOf(5,2,4,20,22,6))
        val faults=examples.flatMap{(key,values)->
            val row=MiniScanBlock("S6_"+key,"Блок "+key,values.map{"Код "+it},true,oemReference=scopes[key])
            values.indices.map{index->
                val entry=miniDriverFault(row,index)!!
                assertTrue(key+" "+entry.code,entry.referenceOnly)
                assertEquals("Активность неизвестна",entry.status)
                assertTrue(entry.description.isNotBlank() && entry.action.isNotBlank())
                assertFalse(miniDriverFault(row.copy(oemReference=null),index)!!.referenceOnly)
                entry
            }
        }
        assertEquals(39,faults.size)
        val disputed=faults.single{it.ambiguous}
        assertEquals("Код 8704",disputed.code)
        assertTrue(disputed.description.contains("NOx") && disputed.description.contains("наддува"))
        assertNotEquals(faults.first{it.code=="Код 3"}.description,faults.first{it.code=="Код 2"}.description)
    }

    @Test fun networkStateOnlyComesFromTheRecordedNetworkLabel(){
        val row=MiniScanBlock("CAN/0","Двигатель",
            listOf("Активная · SPN 110 / FMI 3\nПример","Сохранённая · SPN 110 / FMI 3\nПример"),true,
            networkSystem=TruckSystem.ENGINE,activeResult="1",storedResult="1")
        assertEquals("Активная",miniDriverFault(row,0)!!.status)
        assertEquals("Сохранённая",miniDriverFault(row,1)!!.status)
        assertEquals("Активность неизвестна",miniDriverFault(row.copy(networkSystem=null),0)!!.status)
        assertEquals("1 ошибка",miniFaultCount(1))
        assertEquals("2 ошибки",miniFaultCount(2))
        assertEquals("13 ошибок",miniFaultCount(13))
        assertEquals("21 ошибка",miniFaultCount(21))
    }
}
