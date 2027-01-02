package ru.traksos.minidiagnostic

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class MiniChinaCanTest {
    private val faw=MiniUdsAuto.plans.getValue("FAW_CA6SM4")
    private val engine=faw.primary.single() as MiniDriverStep.Uds
    private val identify="*668_1_500_18DB33F1_18DAF100_000_0_22_F8_10#"
    private val physical="*668_1_500_18DA00F1_18DAF100_000_0_19_42_33_08_1E#"
    private val commands=listOf("*20A","*201","*203",identify,"*607","*203",physical,"*607","*203")
    private val valid="*89 66 51 255 30 4 2 17 34 51 8"
    private val empty="*89 66 51 255 30 4"
    private val meter=MiniDriverProgress(faw,faw.primary)
    private class Trace(val result:MiniBenchResult,val tx:List<String>){
        val row get()=result.blocks.single()
    }

    // Synthetic CDP+ decimal replies. The functional ID and physical DTC
    // request each need their own close and an independent idle confirmation.
    private fun exchange(id:String="*98 248 16 1",table:String=valid,
                         idClose:String="*1",idIdle:String="*0 2340",
                         dtcClose:String="*1",dtcIdle:String="*0 2340",dropAt:Int=-1):Trace {
        val sent=mutableListOf<String>()
        val request=MiniUdsSession.request(faw,engine)
        val result=request.run({cmd,_->
            val index=sent.size
            sent.add(cmd)
            if(index==dropAt)throw IOException("link")
            when(cmd){
                "*20A" -> "*CDP+"
                "*201" -> "*3201"
                "*203" -> when{
                    physical in sent -> dtcIdle
                    identify in sent -> idIdle
                    else -> "*0 2340"
                }
                identify -> id
                physical -> table
                "*607" -> if(physical in sent)dtcClose else idClose
                else -> throw AssertionError(cmd)
            }
        },{})
        return Trace(result,sent)
    }

    @Test fun fawReadsOnlyThePhysicalWwhGroupFollowingPositiveF810(){
        val trace=exchange()
        assertEquals(commands,trace.tx)
        assertEquals(engine.id,trace.row.id)
        assertTrue(trace.result.message,trace.row.listRead)
        assertFalse(meter.missing(engine,trace.result))
        val code=trace.row.codes.single()
        assertTrue(code,"112233" in code && "статус 08" in code && "класс 02" in code)
        assertTrue(MiniDriverPlan.canContinue(trace.result))
    }

    @Test fun absentOrMismatchedF810CannotTriggerASecondOpening(){
        for(id in listOf("*","*255","*!","*98 248 16","*98 248 16 0","*98 248 16 255",
            "*98 248 16 1 0","*98 248 17 1","*98 241 145 1","*127 34 49","*127 34 120")){
            val trace=exchange(id=id)
            assertTrue(id,identify in trace.tx)
            assertFalse(id,physical in trace.tx)
            assertEquals(id,1,trace.tx.count{it.startsWith("*668")})
            assertFalse(id,trace.row.listRead)
            assertTrue(id,meter.missing(engine,trace.result))
        }
    }

    @Test fun lostIdentityOrUnconfirmedFirstCloseStopsBeforeThePhysicalRequest(){
        for(trace in listOf(exchange(dropAt=3),exchange(dropAt=4),exchange(dropAt=5),
            exchange(idClose="*255"),exchange(idIdle="*1 2340"))){
            assertFalse(physical in trace.tx)
            assertFalse(trace.row.listRead)
            assertFalse(MiniDriverPlan.canContinue(trace.result))
        }
    }

    @Test fun onlyACompletePositiveTableCanBeEmpty(){
        val none=exchange(table=empty)
        assertEquals(commands,none.tx)
        assertTrue(none.row.listRead && none.row.codes.isEmpty())
        assertFalse(meter.missing(engine,none.result))
        for(reply in listOf("*255","*!","*127 25 49","*127 25 120","*89 2 255",
            "*89 66 51 255 30","*89 66 51 255 30 3","$empty 2 17 34 51",
            "*89 66 52 255 30 4","*89 66 51 247 30 4","*89 66 51 255 0 4",
            "$empty 0 0 0 0 0","$empty 2 17 34 51 1","$empty 32 17 34 51 8",
            "$empty 2 255 255 255 8","$valid 2 17 34 51 8")){
            val trace=exchange(table=reply)
            assertTrue(reply,physical in trace.tx)
            assertFalse(reply,trace.row.listRead)
            assertTrue(reply,meter.missing(engine,trace.result))
            assertNotEquals(reply,MiniBlockPhase.CLEAR,miniBlockPhase(trace.row,false,false))
        }
    }

    @Test fun lostPhysicalReplyOrUnconfirmedFinalCloseCannotCompleteTheRead(){
        for(trace in listOf(exchange(dropAt=6),exchange(dtcClose="*255"),exchange(dtcIdle="*1 2340"))){
            assertTrue(physical in trace.tx)
            assertFalse(trace.row.listRead)
            assertTrue(meter.missing(engine,trace.result))
            assertFalse(MiniDriverPlan.canContinue(trace.result))
        }
    }

    @Test fun yuejinGroupsUseTheirOwnPhysicalPairsAndTheFaTester(){
        val d1=MiniUdsAuto.plans.getValue("YUEJIN_D1")
        val y26b=MiniUdsAuto.plans.getValue("YUEJIN_Y26B")
        for((plan,expected) in listOf(d1 to setOf("F4","25"),y26b to setOf("F4","25","21"))){
            val steps=plan.primary.map{it as MiniDriverStep.Uds}
            assertEquals(expected.size,steps.size)
            assertEquals(expected,steps.map{it.target.address}.toSet())
            for(step in steps){
                val target=step.target
                assertEquals("FA",target.tester)
                assertEquals("18DA"+target.address+"FA",target.tx)
                assertEquals("18DAFA"+target.address,target.rx)
                assertTrue(target.opening.contains("_"+target.tx+"_"+target.rx+"_"))
                assertTrue(runCatching{MiniUdsSession.request(faw,step)}.isFailure)
            }
        }
        for(step in y26b.primary){
            assertTrue(runCatching{MiniUdsSession.request(d1,step as MiniDriverStep.Uds)}.isFailure)
        }
    }
}
