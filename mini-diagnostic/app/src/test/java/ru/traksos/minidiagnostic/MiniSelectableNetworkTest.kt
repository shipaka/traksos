package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSelectableNetworkTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))

    @Test fun oneConfirmedLinePerAttempt(){
        val v=truck("МАЗ","4371",2020)
        val options=MiniDriverPlan.lineChoices(v)
        assertEquals(2,options.size)
        assertEquals(2,options.map{it.choiceLabel}.distinct().size)
        assertEquals(setOf("*65B_6E_250","*65B_6E_500"),options.map{requireNotNull(it.chosenLine).initCommand}.toSet())
        for(p in options){
            val step=p.steps(true).single() as MiniDriverStep.Network
            assertTrue(p.current())
            assertTrue(MiniFieldNetwork.events(p,step).contains("SELECTED_SAE_LINE_"+step.route.name))
            val wrong=options.single{it!=p}.primary.single() as MiniDriverStep.Network
            assertTrue(runCatching{MiniFieldNetwork.events(p,wrong)}.isFailure)
        }
        assertTrue(MiniDriverPlan.lineChoices(v.forSystem(TruckSystem.BRAKES)).isEmpty())
        assertTrue(MiniDriverPlan.lineChoices(truck("Unknown","Unlisted",2020)).isEmpty())
    }

    @Test fun visibleCandidatesReachJournalAndReader(){
        val options=miniDriverIndex.values.flatten().flatMap{it.plans.values.flatten()}.filter{it.chosenLine!=null}
        assertTrue(options.any{it.truck?.make=="МАЗ"})
        assertTrue(options.any{it.truck?.make=="Shacman"})
        val models=options.map{requireNotNull(it.truck)}.map{it.make to it.model}.distinct()
        for(chassis in listOf("5340","5440","6312","6430")){
            for((suffix,engine) in listOf("В7" to "ЯМЗ-6511 ·","В9" to "ЯМЗ-651 ·")){
                val matched=options.filter{it.truck?.make=="МАЗ" && it.truck?.model==chassis+suffix}
                assertEquals(setOf(250,500),matched.map{requireNotNull(it.chosenLine).kbps}.toSet())
                for(p in matched){
                    assertTrue(p.requirement.contains(engine))
                    assertEquals("6/14",p.chosenLine?.pins)
                    val step=p.primary.single() as MiniDriverStep.Network
                    assertEquals("YMZ651_DLC",step.scope)
                    assertTrue(MiniFieldNetwork.events(p,step).contains("SELECTED_SAE_YMZ651_DLC"))
                }
            }
        }
        println("SELECTABLE_MODELS "+models.size+" "+models.joinToString())
        for(p in options){
            val s=p.steps(true).single() as MiniDriverStep.Network
            assertEquals(s.route,p.chosenLine)
            assertTrue(p.current())
            assertEquals(1,MiniFieldNetwork.events(p,s).count{it.startsWith("SELECTED_SAE_LINE_")})
        }
    }
}
