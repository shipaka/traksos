package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class MiniUdsSessionTest {
    private val mb=MiniUdsAuto.plans.getValue("MB_60")
    private val volvo=MiniUdsAuto.plans.getValue("VOLVO_1F40")
    private val renault=MiniUdsAuto.plans.getValue("RENAULT_T_EURO_VI")
    private class Trace(val result:MiniBenchResult,val tx:List<String>,val events:List<String>)

    private fun exchange(p:MiniDriverPlan=mb,step:MiniDriverStep.Uds=p.primary.first() as MiniDriverStep.Uds,
                         id:String="*98 241 "+step.target.did+" 80 81",dtc:String="*89 2 255 17 34 51 9",
                         alt:String="*98 241 135 72",close:String="*1",idle:String="*0 2340",
                         failure:String?=null,version:String="*3201"):Trace {
        val req=MiniUdsSession.request(p,step)
        val tx=mutableListOf<String>()
        val events=mutableListOf<String>()
        val result=req.run({cmd,ms->
            assertTrue(ms in 3000..12000L)
            tx.add(cmd)
            if(cmd==failure)throw IOException("link")
            when(cmd){
                "*203" -> if("*607" in tx)idle else "*0 2340"
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> version
                "*60b" -> "*128"
                "*60bc" -> "*121"
                step.target.opening -> id
                "*608_22_F1_87" -> alt
                "*608_19_02_FF" -> dtc
                "*607" -> close
                else -> throw AssertionError(cmd)
            }
        },{events.add(it)})
        return Trace(result,tx,events)
    }

    @Test fun eachPhysicalPairHasItsOwnIdentityRequestTableAndClose(){
        for(p in MiniUdsAuto.plans.values.filter{it.udsGroup?.wwh!=true}){
            val meter=MiniDriverProgress(p,p.primary)
            for(item in p.primary){
                val step=item as MiniDriverStep.Uds
                val r=exchange(p,step)
                val row=r.result.blocks.single()
                assertTrue(row.listRead)
                assertFalse(meter.missing(step,r.result))
                assertEquals(step.id,row.id)
                assertEquals(listOf("DTC 112233 · статус 09"),row.codes)
                assertEquals(1,row.origins.size)
                assertEquals(step.target.commands,r.tx.takeLast(4))
                assertEquals(1,r.tx.count{it.startsWith("*668")})
                assertEquals(step.id+"_CLOSED",r.events.last())
                assertTrue(MiniDriverPlan.canContinue(r.result))
            }
        }
    }

    @Test fun noAnswerAndEmptyTableRemainDifferent(){
        val absent=exchange(id="*255")
        assertFalse(absent.result.blocks.single().responded)
        assertFalse(absent.result.blocks.single().listRead)
        assertTrue(MiniDriverPlan.canContinue(absent.result))
        assertFalse(absent.tx.any{it.startsWith("*608")})
        val ok=exchange(renault,dtc="*89 2 13",version="*3200")
        assertTrue(ok.result.blocks.single().listRead)
        assertTrue(ok.result.blocks.single().codes.isEmpty())
        assertEquals(2,ok.tx.count{it=="*200"})
        assertEquals(2,ok.tx.count{it=="*60bc"})
        val missing=exchange(volvo,dtc="*255")
        assertTrue(missing.result.blocks.single().responded)
        assertFalse(missing.result.blocks.single().listRead)
    }

    @Test fun onlyExplicitOutOfRangeEnablesF187(){
        val alternate=exchange(volvo,id="*127 34 49")
        assertTrue(alternate.result.blocks.single().listRead)
        assertEquals(listOf("*608_22_F1_87","*608_19_02_FF","*607","*203"),alternate.tx.takeLast(4))
        for(response in listOf("*127 34 33","*127 34 17","*127 34 51","*127 34 120","*98 241 129 84",
                "*98 241 145 0 255 32","*98 241 145 01","*98 241 145 256","*98 241 145")){
            val bad=exchange(id=response)
            assertFalse(response,bad.tx.any{it.startsWith("*608")})
            assertFalse(bad.result.blocks.single().listRead)
        }
        assertFalse("*608_19_02_FF" in exchange(id="*127 34 49",alt="*98 241 145 1").tx)
        assertFalse("*608_19_02_FF" in exchange(volvo,id="*98 241 145 84").tx)
        val refused=exchange(dtc="*127 25 17")
        assertTrue(refused.result.blocks.single().refused)
        assertTrue(MiniDriverPlan.canContinue(refused.result))
    }

    @Test fun neverAdvanceOnTruncatedWrongServiceOrFailedClose(){
        for(reply in listOf("*89 2 0","*89 2 255 1 2 3","*89 2 255 1 2 3 0","*89 2 1 1 2 3 2",
            "*89 2 255 1 2 3 9 1 2 3 4","*89 10 255","*127 25 120")){
            val bad=exchange(dtc=reply)
            assertFalse(reply,bad.result.blocks.single().listRead)
            assertFalse(MiniDriverPlan.canContinue(bad.result))
        }
        for(bad in listOf(exchange(close="*255"),exchange(idle="*1 2340"),exchange(failure="*608_19_02_FF"))){
            assertTrue(bad.result.transportIssue)
            assertFalse(bad.result.blocks.single().listRead)
            assertFalse(MiniDriverPlan.canContinue(bad.result))
        }
        val busy=exchange(version="*1234")
        assertFalse(busy.tx.any{it.startsWith("*668")})
        assertTrue(busy.result.transportIssue)
        val broken=exchange(failure="*608_19_02_FF")
        assertFalse("*607" in broken.tx)
    }
}
