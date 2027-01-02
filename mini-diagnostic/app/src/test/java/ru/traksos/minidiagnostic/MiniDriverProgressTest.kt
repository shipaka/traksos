package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverProgressTest {
    private fun truck(make:String,model:String,year:Int):MiniDriverPlan {
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!
        return requireNotNull(MiniDriverPlan.forTruck(v))
    }
    private fun row(id:String)=MiniScanBlock(id,id,emptyList(),true)
    private fun result(rows:List<MiniScanBlock>)=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=rows)

    @Test fun liveScaniaUsesOnlyTheChosenPassAndNeverTheArchiveQueue(){
        val full=truck("Scania","G",2011)
        val variants=listOf(full to 26,full.scaniaSeven()!! to 7,full.onlyBlock(full.eight()!!)!! to 8,
            full.onlyBlock(full.blocks().last())!! to 1,full.onlyBlock(full.directChoice("19")!!)!! to 1)
        for((plan,count) in variants){
            val progress=MiniDriverProgress(plan,plan.steps(false))
            val ids=progress.queue.map{it.first}
            assertEquals(count,ids.size)
            assertFalse("S6_21" in ids)
            assertEquals(ScaniaS6.targets(plan.block?.scaniaAddress,plan.scaniaPass).map{"S6_"+it},ids)
            assertEquals(ids.first(),progress.current(MiniDriverStep.Scania))
            val queue=miniBlockBoard(emptyList(),progress.queue,ids.first(),true,false)
            assertEquals(1,queue.items.count{it.phase==MiniBlockPhase.READING})
            assertEquals(count-1,queue.items.count{it.phase==MiniBlockPhase.WAITING})
            assertEquals(0,queue.read)
            assertEquals(0,queue.answered)
            val rows=ids.map(::row)
            assertFalse(progress.missing(MiniDriverStep.Scania,result(rows)))
            assertTrue(progress.missing(MiniDriverStep.Scania,result(rows.dropLast(1))))
            assertTrue(progress.summary(rows,false).contains("Списки ошибок получены · $count\nАдресов в плане · $count"))
        }
    }

    @Test fun anInterruptedScanKeepsObservedCodesWithoutCountingPartialOrForeignLists(){
        val full=truck("Scania","G",2011)
        val plan=full.onlyBlock(full.eight()!!)!!
        val progress=MiniDriverProgress(plan,plan.steps(false))
        val partial=row("S6_0B").copy(complete=false,codes=listOf("Код 2790"))
        val rows=listOf(row("S6_00"),partial,row("S6_17").copy(refused=true))
        val board=miniBlockBoard(rows,progress.queue,null,false,false,incomplete=true)
        assertEquals(1,board.read)
        assertEquals(1,board.codes)
        assertEquals(5,board.items.count{it.phase==MiniBlockPhase.SKIPPED})
        assertTrue(progress.summary(rows+row("S6_21"),false).contains("Списки ошибок получены · 1\nАдресов в плане · 8"))
        assertTrue(progress.missing(MiniDriverStep.Scania,result(rows)))
    }

    @Test fun actrosDoesNotTreatLinkChecksOrTheOptionalObdStageAsManufacturerLists(){
        val plan=truck("Mercedes-Benz","Actros MP3",2013)
        val base=MiniDriverProgress(plan,plan.steps(false))
        val extra=MiniDriverProgress(plan,plan.steps(true))
        assertEquals(16,base.queue.size)
        assertEquals(2,base.linkIds.size)
        assertEquals(base.queue,extra.queue.dropLast(1))
        assertEquals("OBD_ENGINE",extra.queue.last().first)
        val rows=plan.primary.map { step ->
            val profile=(step as MiniDriverStep.Address).profile
            assertEquals(profile.name,base.current(step))
            val block=row(profile.name).copy(linkOnly=!profile.canReadList)
            assertFalse(base.missing(step,result(listOf(block))))
            assertTrue(base.missing(step,result(listOf(block.copy(complete=false)))))
            block
        }
        val board=miniBlockBoard(rows,base.queue,null,false,false,linkChecks=base.linkIds)
        assertEquals(16,board.answered)
        assertEquals(14,board.read)
        assertEquals(14,board.plannedCount-board.linkCheckCount)
        assertEquals("Чтение завершено",board.title)
        assertFalse(base.summary(rows,false).contains("OBD"))
        val oneMissing=rows.dropLast(1)
        assertTrue(extra.summary(oneMissing,false).contains("Только связь · ответили 1 · проверок в плане 2"))
        assertTrue(extra.summary(oneMissing,false).contains("OBD · не проверен"))
        assertTrue(extra.summary(rows,true).contains("OBD · списки не получены"))
        val final=extra.summary(rows+row("OBD_ENGINE"),true)
        assertTrue(final.contains("Фирменные списки ошибок · 14\nАдресов в плане · 14"))
        assertTrue(final.contains("Только связь · ответили 2 · проверок в плане 2"))
        assertTrue(final.contains("OBD · оба списка получены"))
        assertTrue(extra.summary(rows+row("OBD_ENGINE").copy(complete=false),true).contains("не полностью"))
    }

    @Test fun noRowFromAnEarlierStepCannotBeHiddenByTheNextReply(){
        val plan=truck("Mercedes-Benz","Actros MP3",2013)
        val progress=MiniDriverProgress(plan,plan.steps(true))
        val last=plan.extra.single()
        val good=result(listOf(row("OBD_ENGINE")))
        assertTrue(progress.missing(last,result(emptyList())))
        assertTrue(progress.missing(last,good.copy(journalIssue=true)))
        assertTrue(progress.missing(last,good.copy(transportIssue=true)))
        assertTrue(progress.missing(last,good.copy(outcome=MiniBenchOutcome.SPP_NO_ECU_DATA)))
        assertFalse(progress.missing(last,good))
        val network=MiniDriverPlan.isuzuFNetwork()
        val dynamic=MiniDriverProgress(network,network.steps(false))
        assertTrue(dynamic.queue.isEmpty())
        assertTrue(dynamic.missing(network.primary.single(),result(emptyList())))
        assertEquals("Частичное чтение",miniBlockBoard(good.blocks,emptyList(),null,false,false,incomplete=true).title)
    }

    @Test fun fh4CountsTheSelectedUdsListsAndKeepsIncompleteCodesVisible(){
        val plan=truck("Volvo","FH4",2019)
        val progress=MiniDriverProgress(plan,plan.steps(false))
        val ids=listOf("VOLVO_A10","VOLVO_A28")
        assertEquals(ids,progress.queue.map{it.first})
        assertTrue(progress.linkIds.isEmpty())
        val partial=row(ids.first()).copy(complete=false,codes=listOf("DTC 112233"))
        val rows=listOf(partial,row(ids.last()))
        assertTrue(progress.summary(rows,false).contains("Списки ошибок получены · 1\nАдресов в плане · 2"))
        val board=miniBlockBoard(rows,progress.queue,null,false,false,incomplete=true)
        assertEquals(1,board.read)
        assertEquals(1,board.codes)
        assertEquals(2,board.answered)
        for((index,step) in plan.primary.withIndex()){
            val id=ids[index]
            assertEquals(id,progress.current(step))
            val selected=requireNotNull(plan.onlyBlock(plan.blocks().single{it.step==step}))
            val single=MiniDriverProgress(selected,selected.steps(false))
            assertEquals(id,single.queue.single().first)
            for(meter in listOf(progress,single)){
                val success=row(id)
                val other=row(ids[1-index])
                assertFalse(meter.missing(step,result(listOf(success))))
                for(bad in listOf(other,success.copy(linkOnly=true),success.copy(complete=false),
                    success.copy(refused=true),success.copy(responded=false)))
                    assertTrue(meter.missing(step,result(listOf(bad))))
                assertTrue(meter.missing(step,result(listOf(success,other))))
            }
            val expected=if(id==partial.id)"Списки ошибок получены · 0" else "Списки ошибок получены · 1"
            assertTrue(single.summary(rows,false).contains(expected))
        }
    }

    @Test fun theSameMidInTheVolvoAndStandardReadersHasSeparateResults(){
        val plan=MiniVolvoBatch.plans.first()
        val progress=MiniDriverProgress(plan,plan.primary)
        val step=MiniDriverStep.Volvo("J80")
        assertTrue(step in plan.primary)
        assertEquals("VOLVO_J80",progress.current(step))
        assertEquals(plan.primary.map{"VOLVO_"+(it as MiniDriverStep.Volvo).key},progress.queue.map{it.first})
        assertTrue(progress.missing(step,result(listOf(row("SAE1587_S80")))))
        assertFalse(progress.missing(step,result(listOf(row("VOLVO_J80")))))
        val other=MiniDriverStep.Field(CdpBtBenchProfile.ISUZU_F_ENGINE)
        assertNull(progress.current(other))
    }
}
