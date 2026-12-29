package ru.traksos.minidiagnostic

import org.junit.Test

class MiniReadCommandsTest {
    @Test fun exactUsbAndRejectedInput(){
        val plan=MiniDriverPlan.tk4()
        val entry=MiniReadCommands.Entry(plan,MiniReadCommands.routes(plan.primary.single()))
        val all=listOf(entry)
        for(q in listOf("Isuzu 2016 TK4","*655_6C_F1","*605_k_2000_6C_29_F1_3F","*608_6C_29_F1_19_D2_FF_00")){
            check(MiniReadCommands.find(all,q).single().plan==plan)
        }
        for(q in listOf("*608_6C_29_F1_14","*655_6C_F2","*655_6C_F1 *607","Scania"))
            check(MiniReadCommands.find(all,q).isEmpty())
    }

    @Test fun primaryRoutesOnly(){
        val lines=MiniReadCommands.routes(MiniDriverStep.Scania)
        check(lines.size==ScaniaS6.addresses().size)
        check(lines.single{it.commands.first()=="*66A_1_250_18DA0BFA_18DAFA0B_000_0"}.commands.last()=="*608_17_FF_FF")
        for(p in AddressedFaultProfile.entries)
            check(MiniReadCommands.routes(MiniDriverStep.Address(p)).isNotEmpty()==p.canReadList)
        check(MiniReadCommands.routes(MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_EBS)).isEmpty())
        for(route in CdpJ1939Route.entries){
            val commands=MiniReadCommands.routes(MiniDriverStep.Network(route,"test")).single().commands
            check(commands==listOf(route.initCommand,"*608V00_FE_CA","*608V00_FE_CB"))
        }
    }

    @Test fun standaloneNetworkUsesOnlyTheExistingSecondLine(){
        val plans=MiniReadCommands.entries(null,miniDriverIndex)
        val hits=MiniReadCommands.find(plans,"*65B_3B_250").filter{it.plan.chassisOnly}
        val selected=hits.mapNotNull{it.plan.truck}.toSet()
        val expected=mutableSetOf<Triple<String,String,Int>>()
        for(p in MiniChassisLinks.profiles)for(y in p.years)expected.add(Triple(p.make,p.label,y))
        for(a in MiniObdApplications.applications){
            if(a.profile==MiniObdVehicle.MACK_V4 ||
                (a.profile==MiniObdVehicle.VOLVO_V5 && (a.model in setOf("VN","VHD","VAH") ||
                    (a.model=="VNL" && a.year>=2022))))expected.add(Triple(a.make,a.model,a.year))
        }
        check(expected.size==83)
        val keys=selected.map{Triple(it.make,it.model,it.year)}.toSet()
        check(keys.containsAll(expected)){(expected-keys).toString()}
        for(hit in hits){
            val p=hit.plan
            val v=requireNotNull(p.truck)
            val full=requireNotNull(MiniDriverPlan.forTruck(v))
            check(full.extra==p.steps(true) && p.steps(false)==p.steps(true))
            check(p.current() && p.extra.isEmpty() && !MiniProtocolSearch.paired(p))
            val step=p.primary.single() as MiniDriverStep.Network
            check(step.route==CdpJ1939Route.CAN_3_11_250)
            check(hit.route.commands==listOf("*65B_3B_250","*608V00_FE_CA","*608V00_FE_CB"))
            check("SELECTED_SAE_LINE_CAN_3_11_250" in MiniFieldNetwork.events(p,step))
            check(!p.copy(primary=listOf(step.copy(route=CdpJ1939Route.CAN_3_11_500))).current())
            check(!p.copy(primary=listOf(step.copy(scope="OTHER"))).current())
            check(!p.copy(extra=full.primary).current())
            check(!p.copy(truck=v.forSystem(TruckSystem.BRAKES)).current())
        }
        check(MiniDriverPlan.tk4().standaloneChassis()==null)
        check(MiniDriverPlan.trailer(false).standaloneChassis()==null)
    }
}
