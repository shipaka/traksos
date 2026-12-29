package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniServiceNetworkTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    @Test fun noSilentOverrideOrDefault(){
        val v=truck("IVECO","Stralis",2016)
        val offer=requireNotNull(MiniServiceNetwork.guided(v))
        assertEquals(MiniServiceNetwork.scope,offer.scope)
        assertTrue(offer.automaticRoutes().isEmpty())
        assertFalse(offer.allows(offer.routes,true,true))
        assertFalse(offer.allows(offer.routes.take(1),false,true))
        assertNull(MiniServiceNetwork.offer(v.forSystem(TruckSystem.BRAKES)))
        assertNull(MiniServiceNetwork.offer(truck("IVECO","Stralis X",2016)))
        assertNull(MiniServiceNetwork.offer(truck("КамАЗ","43118",2024)))
        for(known in listOf(truck("Scania","P",2012),truck("Shacman","X6000",2022),truck("КамАЗ","65115",2012))){
            assertEquals(requireNotNull(MiniSelectedSae.offer(known)),MiniServiceNetwork.guided(known))
        }
    }
    @Test fun cumminsRequiresIndependentLineSelection(){
        for(model in "5308 65228 4308 43253 44108 53228 53229 54115 6460 65225 65226".split(" ")){
            assertTrue(model in KamazModelReference.choices)
            val v=truck("КамАЗ",model,2012)
            val offer=requireNotNull(MiniServiceNetwork.offer(v))
            assertTrue(offer.note.contains("Cummins"))
            assertTrue(offer.automaticRoutes().isEmpty())
            assertFalse(offer.allows(offer.routes,true,true))
            assertNull(MiniServiceNetwork.offer(v.forSystem(TruckSystem.BRAKES)))
        }
    }
    @Test fun wiringIsSpecificToVariant(){
        fun note(make:String,model:String)=requireNotNull(MiniServiceNetwork.offer(truck(make,model,2022))).note
        assertTrue(note("FAW","J6").contains("K75/K53"))
        assertFalse(note("FAW","J6P").contains("K75/K53"))
        assertTrue(note("SITRAK","C7H").contains("UDS"))
        assertFalse(note("SITRAK","C9H").contains("UDS"))
        assertTrue(note("MAN","TGX").contains("186/185"))
        assertFalse(note("MAN","TGL").contains("186/185"))
        assertTrue(note("Scania","G").contains("5H/9L"))
    }
    @Test fun countReachableChoicesOnly(){
        val seen=sortedMapOf<String,MutableSet<String>>()
        for((make,groups) in miniDriverIndex)for(group in groups)for(plans in group.plans.values)for(plan in plans){
            val line=plan.chosenLine ?:continue
            val step=plan.steps(true).single() as MiniDriverStep.Network
            if(!MiniServiceNetwork.needsLead(step.scope))continue
            assertTrue(plan.current())
            assertEquals("6/14",line.pins)
            assertEquals(line,step.route)
            assertEquals(1,MiniFieldNetwork.events(plan,step).count{it.startsWith("SELECTED_SAE_LINE_")})
            seen.getOrPut(make.maker){sortedSetOf()}.add(requireNotNull(plan.truck).model)
        }
        println("SERVICE_CHOICES "+seen)
        val expected="5308 65228 4308 43253 44108 53228 53229 54115 6460 65225 65226".split(" ")
        val missing=expected-seen["КамАЗ"].orEmpty()
        assertTrue("Нет в меню КамАЗ: $missing",missing.isEmpty())
        for(make in listOf("КамАЗ","MAN","Volvo","Scania","Mercedes-Benz","IVECO","Foton","HOWO","FAW","SITRAK","Shacman"))
            assertTrue(make,seen[make].orEmpty().isNotEmpty())
    }
}
