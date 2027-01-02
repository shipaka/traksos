package ru.traksos.minidiagnostic

import java.io.EOFException
import org.junit.Assert.*
import org.junit.Test

class MiniJ1587AutoTest {
    private val mids=setOf(128,129,130,131,132,133,136,137,138,139,140,141,142,143,144,145,146,
        147,150,151,154,155,158,159,160,161,162,163,164,165,166,167,168,169,170,171,173,174,175,
        176,177,178,179,181,183,184,185,186,187,188,190,191,195,200,201,202,203,204,205,206,207,
        208,209,211,212,213,214,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,
        232,233,234,235,238,241,245,246,247,248,249,250,253,254)
    private val plans get()=MiniJ1587Auto.plans
    private val first get()=plans.first()
    private val step get()=first.primary.first() as MiniDriverStep.Volvo
    private val request get()=MiniVolvoBatch.request(first,step)
    private val setup=listOf("*203","*20A","*200","*201","*60b","*60bc",
        "*203","*200","*201","*60b","*60bc")
    private val close=listOf("*607","*203")

    // Synthetic decimal CDP replies. The component ID deliberately has no Volvo marker.
    private class Trace(val result:MiniBenchResult,val sent:List<String>,val events:List<String>){
        val row get()=result.blocks.single()
    }
    private fun identity(mid:Int)="*243 8 $mid 84 69 83 84 49 42 42"
    private fun replay(req:MiniVolvoRead.Request=request,opening:String="*1",
                       id:String=identity(req.route.mid),ready:String="*1 2300",
                       table:String?="*194 3 45 163 7",closed:String="*1",idle:String="*0 2282"):Trace {
        val sent=mutableListOf<String>()
        val events=mutableListOf<String>()
        val labels=mapOf("${req.route.mid}/PID/45/3" to "OEM_LABEL")
        val result=MiniVolvoRead.run(req,labels,{cmd,_->
            val previous=sent.lastOrNull()
            sent+=cmd
            when(cmd){
                "*203" -> when(previous){
                    "*608_00_F3" -> ready
                    "*607" -> idle
                    else -> "*0 2282"
                }
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                req.route.open -> opening
                "*605T215" -> "*215"
                "*605R03" -> "*3"
                "*608_00_F3" -> id
                "*608_00_C2" -> table ?: throw EOFException()
                "*607" -> closed
                else -> throw AssertionError("Unexpected command $cmd")
            }
        },{events+=it},{})
        return Trace(result,sent,events)
    }

    @Test fun fullScanHasEachTruckTargetOnceAndMasterSearchFindsTheSameCommands(){
        val all=MiniJ1587Auto.full
        assertTrue(all.permitted(false))
        assertEquals(97,mids.size)
        assertEquals(plans.flatMap{it.primary},all.steps(false))
        assertEquals(mids.size,all.primary.distinct().size)
        assertEquals(mids.size,all.blocks().size)
        assertFalse(MiniScope.from(all).trailer)
        assertTrue(all.acceptsHeld(false))
        val hit=MiniReadCommands.find(MiniReadCommands.entries(null,emptyMap()),"*66F_89").single()
        val one=requireNotNull(MiniReadCommands.singleBlock(hit))
        assertEquals(listOf(MiniDriverStep.Volvo("S89")),one.primary)
        assertEquals(137,MiniVolvoBatch.request(one,one.primary.single() as MiniDriverStep.Volvo).route.mid)
        assertTrue(one.current())
        assertNotEquals(miniShortKey(hit.plan),miniShortKey(one))
        assertFalse(all.copy(primary=all.primary.dropLast(1)).current())
    }

    @Test fun everyMidUsesItsOwnOpeningAndOnlyReadsTheStandardListAfterIdentification(){
        val seen=mutableSetOf<Int>()
        val groups=Routes15.SAE.groupBy{it.profiles}
        assertEquals(groups.size,plans.size)
        for(plan in plans){
            assertNotNull(plan.standard)
            assertNull(plan.truck)
            assertFalse(plan.requiresMaster)
            assertTrue(plan.permitted(false))
            assertTrue(plan.primary.isNotEmpty() && plan.extra.isEmpty())
            assertEquals(plan.primary,plan.blocks().map{it.step})
            val paths=plan.primary.map{Routes15.get((it as MiniDriverStep.Volvo).key)}
            assertEquals(groups.getValue(paths.first().profiles),paths)
            val progress=MiniDriverProgress(plan,plan.steps(false))
            assertEquals(plan.primary.size,progress.queue.size)
            assertTrue(progress.linkIds.isEmpty())
            val rows=plan.primary.mapIndexed { index,item ->
                val target=item as MiniDriverStep.Volvo
                val req=MiniVolvoBatch.request(plan,target)
                val mid=req.route.mid
                val hex=mid.toString(16).uppercase()
                assertTrue("Duplicate MID $mid",seen.add(mid))
                assertEquals("S$hex",target.key)
                assertEquals(target.key,req.route.key)
                assertTrue(req.route.legacy())
                assertFalse(req.direct || req.d4 || req.detail)
                val commands=listOf("*66F_$hex","*605T215","*605R03","*608_00_F3","*203","*608_00_C2")+close
                val route=MiniReadCommands.routes(target).single()
                assertEquals(commands,route.commands)
                assertTrue(route.conditional.isEmpty())
                val trace=replay(req)
                assertEquals(target.key,setup+commands,trace.sent)
                assertEquals(MiniBenchOutcome.SPP_CONNECTED,trace.result.outcome)
                assertTrue(trace.result.message,trace.row.listRead)
                assertFalse(trace.result.message.contains("OEM_LABEL"))
                val code=trace.row.codes.single()
                assertTrue(code,code.contains("PID 45") && code.contains("FMI 3") && code.contains("7"))
                assertTrue(MiniDriverPlan.canContinue(trace.result))
                assertEquals("SAE1587_S$hex",trace.row.id)
                assertEquals(trace.row.id,progress.current(target))
                assertEquals(trace.row.id,progress.queue[index].first)
                assertTrue(progress.queue[index].second.contains("MID $mid"))
                assertFalse(progress.missing(target,trace.result))
                assertEquals(listOf("SAE1587_CABLE_POWER_CONFIRMED","SAE1587_ROUTE_S$hex",
                    "SAE1587_WITH_ID"),req.events())
                assertTrue(req.matches(req.events(),req.label))
                assertFalse(req.matches(req.events().drop(1),req.label))
                assertFalse(req.matches(req.events(),req.label+" "))
                assertEquals(listOf("SAE1587_J1587","SAE1587_TABLE_CODES","SAE1587_CLOSED"),trace.events)
                trace.row
            }
            val board=miniBlockBoard(rows,progress.queue,null,false,false)
            assertEquals(rows.size,board.read)
            assertEquals(rows.size,board.codes)
            assertTrue(progress.summary(rows,false).contains("Списки ошибок получены · ${rows.size}\nАдресов в плане · ${rows.size}"))
        }
        assertEquals(mids,seen)
    }

    @Test fun saeKeysCanNeverEnableDirectModeProprietaryRequestsOrVolvoProfiles(){
        val volvo=requireNotNull(MiniVolvoBatch.plans.first().truck)
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(volvo,"S80")}
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,"J80")}
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,"SFF")}
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,"S88",direct=true)}
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,"S88",d4=true)}
        assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,"S88",detail=true)}
        val original=Routes15.ALL.filter{it.legacy()}.map{it.mid}.toSet()
        assertEquals(32,original.size)
        assertEquals(65,(mids-original).size)
        assertEquals(mids,Routes15.SAE.map{it.mid}.toSet())
        assertTrue(Routes15.SAE.all{it.direct==null && it.tableD4==null})
    }

    @Test fun highTruckMidsRequireTheirOwnIdentityAndExcludeOffBoardAndTransitAddresses(){
        // Synthetic PID 194. MGM e-STROKE bulletin 06-004 rev. 2 lists MID 253, SID 1, FMI 4.
        val full=MiniJ1587Auto.full
        val brake=MiniVolvoBatch.request(full,MiniDriverStep.Volvo("SFD"))
        val restraint=MiniVolvoBatch.request(full,MiniDriverStep.Volvo("SFE"))
        assertEquals(253,brake.route.mid)
        assertEquals(254,restraint.route.mid)
        val trace=replay(brake,table="*194 2 1 52")
        val code=trace.row.codes.single()
        assertTrue(trace.row.listRead && "SID 1" in code && "FMI 4" in code)
        for((req,other) in listOf(brake to restraint,restraint to brake)){
            val mismatched=replay(req,id=identity(other.route.mid))
            assertFalse("*608_00_C2" in mismatched.sent)
            assertFalse(mismatched.row.listRead)
            assertEquals(close,mismatched.sent.takeLast(2))
        }
        for(mid in listOf(157,172,180,182,189,192,210,242,243,244,251,252,255)){
            val key="S"+mid.toString(16).uppercase()
            assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(null,key)}
        }
    }

    @Test fun oneBlockKeepsOnlyTheChosenMidInTheQueueAndOnTheWire(){
        val group=plans.first{it.primary.size>1}
        val choice=group.blocks().last()
        val selected=requireNotNull(group.onlyBlock(choice))
        val target=choice.step as MiniDriverStep.Volvo
        assertTrue(selected.permitted(false))
        assertEquals(group.standard,selected.standard)
        assertEquals(listOf(target),selected.steps(true))
        val req=MiniVolvoBatch.request(selected,target)
        val hit=MiniReadCommands.Hit(group,MiniReadCommands.routes(target).single(),1)
        assertEquals(selected,MiniReadCommands.singleBlock(hit))
        assertNull(MiniReadCommands.singleBlock(hit.copy(count=2)))
        val progress=MiniDriverProgress(selected,selected.primary)
        val id="SAE1587_"+target.key
        assertEquals(id,progress.queue.single().first)
        val board=miniBlockBoard(emptyList(),progress.queue,progress.current(target),true,false)
        assertEquals(MiniBlockPhase.READING,board.items.single().phase)
        assertEquals(0,board.read)
        val trace=replay(req)
        assertEquals(listOf(req.route.open),trace.sent.filter{it.startsWith("*66F_")})
        assertEquals(id,trace.row.id)
        assertFalse(progress.missing(target,trace.result))
        val other=group.primary.first() as MiniDriverStep.Volvo
        assertThrows(IllegalArgumentException::class.java){MiniVolvoBatch.request(selected,other)}
    }

    @Test fun otherGroupsAndVolvoCannotSupplyTheStepOrConfirmTheJournal(){
        val other=plans.last()
        val volvo=MiniVolvoBatch.plans.first()
        val progress=MiniDriverProgress(first,first.primary)
        for(plan in listOf(other,volvo)){
            val foreignStep=plan.primary.first() as MiniDriverStep.Volvo
            val foreign=MiniVolvoBatch.request(plan,foreignStep)
            assertThrows(IllegalArgumentException::class.java){MiniVolvoBatch.request(first,foreignStep)}
            assertThrows(IllegalArgumentException::class.java){MiniVolvoBatch.request(plan,step)}
            assertFalse(request.matches(foreign.events(),request.label))
            assertFalse(request.matches(request.events(),foreign.label))
            val result=replay(foreign).result
            assertTrue(result.blocks.single().listRead)
            assertTrue(progress.missing(step,result))
        }
        assertNull(first.onlyBlock(other.blocks().first()))
        val forged=first.copy(primary=first.primary+step)
        assertFalse(forged.current())
        assertThrows(IllegalArgumentException::class.java){MiniVolvoBatch.request(forged,step)}
        val good=replay().result
        val row=good.blocks.single()
        for(bad in listOf(row.copy(responded=false),row.copy(complete=false),row.copy(linkOnly=true),
            row.copy(refused=true)))assertTrue(progress.missing(step,good.copy(blocks=listOf(bad))))
        assertTrue(progress.missing(step,good.copy(blocks=emptyList())))
        assertTrue(progress.missing(step,good.copy(journalIssue=true)))
    }

    @Test fun wrongMidEmptyIdOrUnconfirmedModeCannotReachPid194(){
        val other=if(request.route.mid==128)130 else 128
        val mid=request.route.mid
        for(trace in listOf(replay(opening="*Wrong cable!"),replay(id=identity(other)),
            replay(id="*243 3 $mid 0 255"),replay(id="*243 4 $mid 32 42 42"),
            replay(id="*243 1 $mid"),replay(ready="*0 2300"))){
            assertFalse("*608_00_C2" in trace.sent)
            assertEquals(close,trace.sent.takeLast(2))
            assertFalse(trace.row.listRead)
            assertFalse(MiniDriverPlan.canContinue(trace.result))
        }
    }

    @Test fun timeoutsWithConfirmedCloseAllowTheNextMidButNeverCountAsEmptyTables(){
        val progress=MiniDriverProgress(first,first.primary)
        val silent=replay(id="*255")
        val identified=replay(table="*255")
        assertFalse("*608_00_C2" in silent.sent)
        assertFalse(silent.row.responded)
        assertTrue(identified.row.responded)
        for(trace in listOf(silent,identified)){
            assertEquals(close,trace.sent.takeLast(2))
            assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,trace.result.outcome)
            assertTrue(MiniDriverPlan.canContinue(trace.result))
            assertTrue(progress.missing(step,trace.result))
            assertFalse(trace.row.listRead)
            assertFalse(trace.events.any{it.endsWith("_TABLE_EMPTY")})
        }
        val empty=replay(table="*194 0")
        assertTrue(empty.row.listRead && empty.row.codes.isEmpty())
        assertFalse(progress.missing(step,empty.result))
        assertEquals(listOf("SAE1587_J1587","SAE1587_TABLE_EMPTY","SAE1587_CLOSED"),empty.events)
        val next=first.primary[1] as MiniDriverStep.Volvo
        val rows=listOf(identified.row,replay(MiniVolvoBatch.request(first,next)).row)
        val board=miniBlockBoard(rows,progress.queue,null,false,false,incomplete=true)
        assertEquals(2,board.answered)
        assertEquals(1,board.read)
        assertEquals(first.primary.size-2,board.items.count{it.phase==MiniBlockPhase.SKIPPED})
        assertTrue(progress.summary(rows,false).contains("Списки ошибок получены · 1\nАдресов в плане · ${first.primary.size}"))
    }

    @Test fun malformedOrUnrelatedRepliesAndLostLinkStopTheBatch(){
        val lost=replay(table=null)
        assertTrue(lost.result.transportIssue)
        assertEquals("*608_00_C2",lost.sent.last())
        for(trace in listOf(replay(table="*194 3 45 163"),replay(table="*196 0"),lost)){
            assertFalse(trace.row.listRead)
            assertTrue(trace.row.codes.isEmpty())
            assertFalse(MiniDriverPlan.canContinue(trace.result))
            if(trace!==lost)assertEquals(close,trace.sent.takeLast(2))
        }
    }

    @Test fun closeAndIdleMustBothBeConfirmedEvenWhenCodesWereReceived(){
        val rejected=replay(closed="*255")
        val busy=replay(idle="*1 2282")
        assertEquals("*607",rejected.sent.last())
        assertEquals(close,busy.sent.takeLast(2))
        for(trace in listOf(rejected,busy)){
            assertTrue(trace.result.transportIssue)
            assertFalse(MiniDriverPlan.canContinue(trace.result))
            assertFalse(trace.row.complete)
            assertEquals(1,trace.row.codes.size)
            assertFalse(trace.events.any{it.endsWith("_CLOSED")})
        }
    }
}
