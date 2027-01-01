package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProtocolSearchTest {
    private fun truck(make:String,model:String,year:Int)=MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!
    private val chassis=CdpJ1939Route.CAN_3_11_250

    private fun checkPair(v:MiniSelectedRead){
        val plan=requireNotNull(MiniDriverPlan.forTruck(v))
        assertTrue(v.label,plan.current() && MiniProtocolSearch.paired(plan))
        val engine=MiniDriverStep.Engine(requireNotNull(MiniObdVehicle.offer(v)))
        val offer=requireNotNull(MiniSelectedSae.offer(v))
        val network=MiniDriverStep.Network(chassis,offer.scope)
        assertEquals(v.label,listOf(engine),plan.steps(false))
        assertEquals(v.label,listOf(engine,network),plan.steps(true))
        assertTrue(MiniSelectedSae.event in MiniFieldNetwork.events(plan,network))
        assertFalse(offer.allows(listOf(chassis),false,true))
        assertFalse(MiniProtocolSearch.pair(v,engine.profile,offer.copy(routes=listOf(CdpJ1939Route.CAN_6_14_250))))
        assertFalse(MiniProtocolSearch.pair(v,engine.profile,offer.copy(scope="OTHER")))
        assertFalse(MiniProtocolSearch.pair(v.forSystem(TruckSystem.BRAKES),engine.profile,offer))
        assertFalse(MiniProtocolSearch.paired(plan.copy(extra=listOf(network.copy(scope="OTHER")))))
    }
    @Test fun documentedNetworksAppearWithBothCatalogueAndQualifiedChoices(){
        val apps=MiniObdApplications.applications.map{truck(it.make,it.model,it.year)}
        assertEquals(47,apps.count{MiniProtocolSearch.paired(requireNotNull(MiniDriverPlan.forTruck(it)))})
        for(v in listOf(truck("Volvo","VN",2016),truck("Volvo","VHD",2021),
            truck("Volvo","VNL",2022),truck("Mack","Anthem",2021),truck("Mack","Granite",2024))){
            checkPair(v)
            checkPair(truck(v.make,requireNotNull(MiniReadModels.exactLabel(v)),v.year))
        }
        checkPair(truck("Mack","Anthem",2018))
        checkPair(truck("Mack","Pinnacle",2013))
        MiniNinePinRead.fawModels.forEach{checkPair(truck("FAW",it,2023))}
    }
    @Test fun noInferenceFromASeriesOrAnotherHarness(){
        for(v in listOf(truck("Scania","G",2012),truck("Volvo","FH4",2019),
            truck("Volvo","VNR Electric",2023),truck("Volvo","VNL",2021),
            truck("Volvo","VNR",2023),truck("Mack","MD6",2023),truck("FAW","J7",2023),
            truck("FAW","J7 diesel",2023),truck("Mack","LR",2014))){
            val p=MiniDriverPlan.forTruck(v) ?: continue
            assertFalse(v.label,MiniProtocolSearch.paired(p))
        }
        val actros=requireNotNull(MiniDriverPlan.forTruck(truck("Mercedes-Benz","Actros MP3",2013)))
        assertTrue(MiniProtocolSearch.paired(actros))
        assertTrue(actros.steps(false).all{it is MiniDriverStep.Address})
        assertEquals(MiniDriverStep.Engine(MiniObdVehicle.ACTROS),actros.steps(true).last())
    }
    @Test fun silentEngineMayAdvanceOnlyAfterCleanClose(){
        val sent=mutableListOf<String>()
        fun reply(answer:String,idle:String="*0 2447")=MiniObdCan.read(MiniObdVehicle.MACK_V4,{cmd,_->
            sent.add(cmd)
            when(cmd){
                "*650","*607"->"*1"
                "*652_9_8"->answer
                "*203"->idle
                else->error(cmd)
            }
        },identify=true)
        val silent=reply("*FF")
        assertTrue(MiniDriverPlan.canContinue(silent))
        assertTrue(silent.blocks.isEmpty())
        assertFalse(MiniDriverPlan.canContinue(silent.copy(journalIssue=true)))
        assertFalse(MiniDriverPlan.canContinue(reply("*FF","*FF")))
        assertFalse(MiniDriverPlan.canContinue(reply("*ISO 15765-4 (CAN 29-250)")))
        assertFalse(MiniDriverPlan.canContinue(reply("*J1939")))
        assertFalse(sent.any{it.startsWith("*608")})
    }
    @Test fun keepObdAndNetworkResultsSeparateWhenInterrupted(){
        val first=MiniScanBlock("OBD_ENGINE","Двигатель",listOf("P0650"),true,responded=true)
        val second=MiniScanBlock("CAN_3_11_250/0","Двигатель",listOf("SPN 110"),false,responded=true)
        val both=MiniProtocolSearch.merge(listOf(first),listOf(second))
        assertEquals(listOf(first,second),both)
        assertEquals(both,MiniProtocolSearch.merge(both,emptyList()))
        assertEquals(both,MiniProtocolSearch.merge(both,listOf(first.copy(codes=emptyList(),complete=false))))
    }
}
