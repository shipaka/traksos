package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MiniUdsAutoTest {
    @Test fun everyGroupAndIndividualStepAvailableWithoutMasterAndWithHeldLink(){
        val groups=MiniUdsAuto.plans.values
        assertEquals(19,groups.size)
        val targets=groups.flatMap{requireNotNull(it.udsGroup).targets}
        assertEquals(88,targets.map{it.tx to it.rx}.toSet().size)
        val keys=mutableSetOf<String>()
        val ids=mutableSetOf<String>()
        for(p in groups){
            val g=requireNotNull(p.udsGroup)
            assertTrue(p.current() && p.permitted(false) && p.acceptsHeld(false))
            assertEquals(g.targets.size,p.blocks().size)
            assertEquals(p.primary,p.steps(true))
            assertFalse(MiniScope.from(p).trailer)
            assertEquals(g.make,MiniScope.from(p).make)
            assertTrue(keys.add(miniShortKey(p)))
            val progress=MiniDriverProgress(p,p.primary)
            for((index,choice) in p.blocks().withIndex()){
                val step=choice.step as MiniDriverStep.Uds
                assertTrue(ids.add(step.id))
                assertEquals(step.id,progress.queue[index].first)
                assertEquals(step.id,progress.current(step))
                assertEquals(g.targets[index],step.target)
                val one=requireNotNull(p.onlyBlock(choice))
                assertEquals(listOf(step),one.primary)
                assertTrue(one.permitted(false) && one.acceptsHeld(false))
                assertTrue(keys.add(miniShortKey(one)))
                val single=MiniUdsSession.request(one,step)
                val group=MiniUdsSession.request(p,step)
                assertTrue(single.matches(single.events,single.label))
                assertFalse(single.matches(group.events,single.label))
                assertFalse(group.matches(group.events.drop(1),group.label))
                assertFalse(group.matches(group.events,single.label))
                assertFalse(one.copy(requirement="").current())
            }
        }
    }

    @Test fun routesOnlyComeFromTheChosenFamily(){
        val actros=MiniUdsAuto.plans.getValue("MB_60")
        val renault=MiniUdsAuto.plans.getValue("RENAULT_T_EURO_VI")
        assertNull(actros.onlyBlock(renault.blocks().first()))
        val foreign=renault.primary.first() as MiniDriverStep.Uds
        assertTrue(runCatching{MiniUdsSession.request(actros,foreign)}.isFailure)
        assertFalse(actros.copy(primary=listOf(foreign)).current())
        assertTrue(MiniUdsAuto.find("*608_14_FF_FF_FF").isEmpty())
        assertTrue(MiniUdsAuto.find("18DAFFFF").isEmpty())
        assertTrue(runCatching{MiniUdsTarget("FF","test","F2")}.isFailure)
        assertTrue(runCatching{MiniUdsTarget("10","test","F1","1F41")}.isFailure)
        assertTrue(runCatching{MiniUdsTarget("01_14","test","F2")}.isFailure)
    }

    @Test fun searchByBrandAndExactPairAndCommand(){
        assertEquals(10,MiniUdsAuto.forBrand("Mercedes-Benz").size)
        assertEquals(3,MiniUdsAuto.forBrand("Renault").size)
        assertEquals(3,MiniUdsAuto.forBrand("Renault Trucks").size)
        assertEquals(2,MiniUdsAuto.forBrand("Mercedes-Benz","actros").size)
        assertEquals(2,MiniUdsAuto.find("actros ebs").size)
        assertEquals("MB_405",MiniUdsAuto.find("18daf1d0").single().udsGroup?.key)
        assertEquals("VOLVO_1F40",MiniUdsAuto.find("1F40F211").single().udsGroup?.key)
        val families=setOf("RENAULT_T_EURO_VI",MiniUdsRenault.DTI8)
        assertEquals(families,MiniUdsAuto.find("18DA10F2").map{it.udsGroup?.key}.toSet())
        val entries=MiniReadCommands.entries("Renault Trucks",emptyMap())
        val hits=MiniReadCommands.find(entries,"18DAF210")
        assertEquals(families,hits.map{it.plan.udsGroup?.key}.toSet())
        val hit=hits.single{it.plan.udsGroup?.key=="RENAULT_T_EURO_VI"}
        val one=requireNotNull(MiniReadCommands.singleBlock(hit))
        val route=MiniReadCommands.routes(one.primary.single()).single()
        assertTrue(route.conditional.single().contains(MiniUdsSession.ALTERNATE))
        assertTrue(route.commands.first().contains("_18DA10F2_18DAF210_"))
    }
}
