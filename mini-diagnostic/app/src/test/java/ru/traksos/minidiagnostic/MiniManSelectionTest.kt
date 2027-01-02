package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniManSelectionTest {
    @Test fun k3IsIndependentOfCanAndNeverExpandsFromTheSearchText(){
        val plan=MiniDriverPlan.manK3
        assertTrue(plan.permitted(false))
        assertTrue(plan.acceptsHeld(false))
        assertFalse(plan.requiresMaster)
        assertFalse(MiniScope.from(plan).trailer)
        assertEquals("MAN",MiniScope.from(plan).make)
        assertFalse(MiniProtocolSearch.paired(plan))
        assertEquals(16,plan.blocks().size)
        assertTrue("KWP-on-CAN" in MiniManKwp.ECAS2.title && "шлюз" in MiniManKwp.ECAS2.title)
        assertTrue("16202" in plan.requirement && "шлюз KWP-on-CAN" in plan.requirement)
        assertTrue("D2868" in plan.requirement && "D20/D26" in plan.requirement)
        assertEquals(plan.primary,plan.steps(true))
        val index=MiniReadCommands.entries("MAN",emptyMap())
        val queue=MiniDriverProgress(plan,plan.primary)
        assertEquals(MiniManKwp.entries.map{it.id},queue.queue.map{it.first})
        for(choice in plan.blocks()){
            val step=choice.step as MiniDriverStep.Man
            val one=requireNotNull(plan.onlyBlock(choice))
            assertTrue(one.permitted(false))
            assertEquals(listOf(step),one.steps(true))
            val req=MiniManSelection.request(plan,step)
            val single=MiniManSelection.request(one,step)
            assertTrue(req.matches(req.events,req.label))
            assertTrue(single.matches(single.events,single.label))
            assertFalse(single.matches(req.events,single.label))
            assertFalse(req.matches(req.events.drop(1),req.label))
            assertFalse(req.matches(req.events,req.label+"!"))
            assertNotEquals(miniShortKey(plan),miniShortKey(one))
            val hit=MiniReadCommands.find(index,step.profile.commands.first()).single()
            assertEquals(one,MiniReadCommands.singleBlock(hit))
            assertEquals(step.profile.commands,hit.route.commands)
            assertEquals(step.profile.id,queue.current(step))
            val other=plan.primary.filterIsInstance<MiniDriverStep.Man>().first{it!=step}
            assertThrows(IllegalArgumentException::class.java){MiniManSelection.request(one,other)}
            assertThrows(IllegalArgumentException::class.java){MiniManSelection.request(MiniJ1587Auto.full,step)}
        }
        assertTrue(MiniReadCommands.find(index,"*64B_03_81_2AA_F0_3E").isEmpty())
        assertTrue(MiniReadCommands.find(index,"*64B_03_81_0B_F0_3E").isEmpty())
        for(p in listOf(MiniManKwp.EBS5,MiniManKwp.OBDU)){
            val exact=MiniReadCommands.find(index,"*64B_03_81_"+p.address+"_F0_3E").single()
            val one=requireNotNull(MiniReadCommands.singleBlock(exact))
            assertEquals(listOf(MiniDriverStep.Man(p)),one.primary)
            assertTrue(one.permitted(false) && one.acceptsHeld(false))
        }
        assertTrue(MiniReadCommands.find(index,"*64B_03_83_61_F0_30_3E_01").isEmpty())
        assertTrue(MiniReadCommands.find(index,"*64B_03_81_FF_F0_3E").isEmpty())
        assertTrue(MiniReadCommands.find(index,"*64B_03_81_20_F0_3E").isEmpty())
        assertFalse(plan.copy(primary=plan.primary.reversed()).current())
        assertFalse(plan.copy(extra=MiniJ1587Auto.full.primary).current())
        assertFalse(plan.copy(requirement="").current())
        assertFalse(plan.copy(standard=MiniJ1587Auto.ALL).current())
    }
}
