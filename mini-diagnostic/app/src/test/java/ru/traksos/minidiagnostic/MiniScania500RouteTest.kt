package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScania500RouteTest {
    private val plan get()=requireNotNull(MiniDriverPlan.forTruck(requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,MiniTruckPicker.candidates.single{it.maker=="Scania"},"S",2018,null))))

    @Test fun explicitSelectionAndExactVehicleRequiredForBothTargets(){
        val p=plan
        assertTrue(p.permitted(false))
        assertFalse(MiniProtocolSearch.paired(p))
        assertEquals(2,p.steps(false).size)
        assertEquals(28,p.steps(true).size)
        assertEquals(MiniScania500.entries.map{MiniDriverStep.Catalog500(it)},p.extra)
        val v=requireNotNull(p.truck)
        val entries=MiniReadCommands.entries("Scania",miniDriverIndex)
        for(step in p.extra.filterIsInstance<MiniDriverStep.Catalog500>()){
            val chosen=p.blocks().single{it.step==step}
            val one=requireNotNull(p.onlyBlock(chosen))
            assertEquals(listOf(step),one.steps(true))
            assertTrue(one.permitted(false))
            val group=MiniScania500Route.request(p,step,true)
            val single=MiniScania500Route.request(one,step,false)
            assertTrue(group.matches(group.events,group.label))
            assertTrue(single.matches(single.events,single.label))
            assertFalse(group.matches(single.events,group.label))
            assertFalse(single.matches(single.events.drop(1),single.label))
            assertFalse(single.matches(single.events,single.label+"!"))
            assertThrows(IllegalArgumentException::class.java){ MiniScania500Route.request(p,step,false) }
            assertThrows(IllegalArgumentException::class.java){ MiniScania500Route.request(one,step,true) }
            assertThrows(IllegalArgumentException::class.java){
                MiniScania500Route.request(p.copy(truck=v.inSpan(2017..2018)),step,true)
            }
            assertThrows(IllegalArgumentException::class.java){
                MiniScania500Route.request(p.copy(extra=p.extra.reversed()),step,true)
            }
            val cmd=MiniReadCommands.routes(step).single()
            assertEquals(step.profile.openings.first(),cmd.commands.first())
            for(open in step.profile.openings){
                val hit=MiniReadCommands.find(entries,open).single{it.plan==p}
                assertEquals(one,MiniReadCommands.singleBlock(hit))
            }
        }
    }

    @Test fun progressKeepsBothScania500TargetsAndUsesTheActualEngineResponse(){
        val p=plan
        val progress=MiniDriverProgress(p,p.steps(true))
        val rows=(listOf("SCANIA_S_ENGINE_1C","SCANIA_S_COORDINATOR")+MiniScania500.entries.map{it.id}).map{
            MiniScanBlock(it,it,emptyList(),true,responded=true)
        }
        assertEquals(rows.map{it.id},progress.visibleQueue(rows).map{it.first})
        assertTrue(progress.summary(rows,false).contains("Списки ошибок получены · 28\nАдресов в плане · 28"))
        for((step,row) in p.steps(true).zip(rows)){
            val result=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=listOf(row))
            assertFalse(progress.missing(step,result))
            assertTrue(progress.missing(step,result.copy(blocks=listOf(row.copy(complete=false)))))
        }
    }
}
