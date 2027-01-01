package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniVolvoBatchTest {
    @Test fun batchIsLimitedToListedLegacyTargetsAndOneMatchingCable(){
        val plans=MiniVolvoBatch.plans
        assertEquals(4,plans.size)
        for(p in plans){
            val v=requireNotNull(p.truck)
            assertFalse(p.permitted(false))
            assertTrue(p.permitted(true))
            assertFalse(p.copy(primary=p.primary.reversed()).current())
            assertFalse(p.copy(primary=p.primary.dropLast(1)).current())
            assertTrue(p.primary.size>1 && p.extra.isEmpty())
            assertTrue(p in MiniRouteCatalog.models.single{it.make==v.make && it.model==v.model}
                .active.single{it.year==v.year}.plans)
            println("VOLVO_BATCH "+p.title+" "+p.primary.size)
            for(step in p.primary){
                val req=MiniVolvoBatch.request(p,step as MiniDriverStep.Volvo)
                assertFalse(req.direct || req.detail || req.d4)
                assertTrue(req.route.legacy() && req.route.mid in MiniVolvoRead.listed(v))
                val commands=MiniReadCommands.routes(step).single().commands
                assertEquals(req.route.open,commands.first())
                assertEquals(listOf("*608_00_C2","*607","*203"),commands.takeLast(3))
                assertTrue(req.matches(req.events(),req.label))
            }
        }
    }

    @Test fun eachReadChecksIdentityAndIdleEvenAfterTimeout(){
        val p=MiniVolvoBatch.plans.first{it.truck?.model=="FH12"}
        for(step in p.primary.filterIsInstance<MiniDriverStep.Volvo>()){
            val req=MiniVolvoBatch.request(p,step)
            val sent=mutableListOf<String>()
            fun run(change:String="",replacement:String=""):MiniBenchResult {
                sent.clear()
                return MiniVolvoRead.run(req,emptyMap(),{cmd,_->
                    sent+=cmd
                    if(cmd==change)replacement else when(cmd){
                        "*203" -> if(sent.dropLast(1).lastOrNull()=="*608_00_F3")"*1 2300" else "*0 2282"
                        "*20A" -> "*CDP+"
                        "*200" -> "*123456"
                        "*201" -> "*3201"
                        "*60b" -> "*128"
                        "*60bc" -> "*121"
                        req.route.open,"*607" -> "*1"
                        "*605T215" -> "*215"
                        "*605R03" -> "*3"
                        "*608_00_F3" -> "*243 6 "+req.route.mid+" 86 79 76 86 79"
                        "*608_00_C2" -> "*194 3 45 163 1"
                        else -> error(cmd)
                    }
                },{},{})
            }
            val success=run()
            assertTrue(success.message,success.blocks.single().complete)
            assertTrue(MiniDriverPlan.canContinue(success))
            assertTrue(MiniDriverPlan.canContinue(run("*608_00_F3","*255")))
            assertFalse("*608_00_C2" in sent)
            assertEquals(listOf("*607","*203"),sent.takeLast(2))
            assertFalse(MiniDriverPlan.canContinue(run(req.route.open,"*Wrong cable!")))
            assertFalse("*608_00_F3" in sent)
            assertFalse(MiniDriverPlan.canContinue(run("*607","*255")))
        }
    }
}
