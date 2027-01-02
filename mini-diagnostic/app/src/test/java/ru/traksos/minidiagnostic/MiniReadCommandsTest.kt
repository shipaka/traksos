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
        val openings=lines.map{it.commands.first()}
        check(openings==ScaniaS6.addresses().filter{it!="21"}.map{ScaniaS6.openingForAddress(it)})
        check(openings.size==26 && ScaniaS6.openingForAddress("21") !in openings)
        check(lines.single{it.commands.first()=="*66A_1_250_18DA0BFA_18DAFA0B_000_0"}.commands.last()=="*608_17_FF_FF")
        for(p in AddressedFaultProfile.entries)
            check(MiniReadCommands.routes(MiniDriverStep.Address(p)).isNotEmpty()==p.canReadList)
        check(MiniReadCommands.routes(MiniDriverStep.Field(CdpBtBenchProfile.ISUZU_F_ENGINE)).isEmpty())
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

    private fun truckPlan(make:String,model:String,year:Int):MiniDriverPlan {
        val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
        return requireNotNull(MiniDriverPlan.forTruck(v))
    }

    @Test fun fh4ExactOpeningSelectsOneBlockAndTheCommonRequestSelectsNeither(){
        val plan=truckPlan("Volvo","FH4",2019)
        val rows=plan.primary.flatMap{MiniReadCommands.routes(it)}
        val index=listOf(MiniReadCommands.Entry(plan,rows))
        check(rows.size==2)
        val both=MiniReadCommands.find(index,"*608_19_02_FF").single()
        check(both.count==2 && MiniReadCommands.singleBlock(both)==null)
        for(key in listOf("A10","A28")){
            val route=Routes15.get(key)
            val hit=MiniReadCommands.find(index,route.open).single()
            check(hit.route.commands==listOf(route.open,"*608_19_02_FF","*607","*203"))
            val one=requireNotNull(MiniReadCommands.singleBlock(hit))
            val step=one.steps(true).single() as MiniDriverStep.Field
            check(MiniFh4Read.request(one,step)?.route==route)
            check(MiniReadCommands.find(index,route.direct).isEmpty())
        }
        for(key in listOf("A11","B10","J80"))
            check(MiniReadCommands.find(index,Routes15.get(key).open).isEmpty())
    }

    @Test fun oneSelectedAddressPerScaniaSession(){
        val full=truckPlan("Scania","G",2012)
        val index=listOf(MiniReadCommands.Entry(full,MiniReadCommands.routes(MiniDriverStep.Scania)))
        check(full.blocks().size==26 && full.blocks().none{it.scaniaAddress=="21"})
        check(MiniReadCommands.singleBlock(MiniReadCommands.find(index,"*608_17_FF_FF").single())==null)
        for(option in full.blocks()){
            val id=requireNotNull(option.scaniaAddress)
            val opening=ScaniaS6.openingForAddress(id)
            val hit=MiniReadCommands.find(index,opening).single()
            val one=requireNotNull(MiniReadCommands.singleBlock(hit))
            check(one.current() && one.block==option && one.steps(true)==listOf(MiniDriverStep.Scania))
            check(!one.copy(block=option.copy(scaniaAddress="ZZ")).current())
            check("SCANIA_ROUTES_1" in requireNotNull(one.truck).scaniaJournalEvents(id))
            val tx=mutableListOf<String>()
            var active=false
            val result=MiniScaniaRead.read(id,{cmd->
                tx.add(cmd)
                when(cmd){
                    "*203" -> if(active)"*1 2450" else "*0 2450"
                    "*20A" -> "*CDP+"
                    "*200" -> "*123456"
                    "*201" -> "*3201"
                    "*60b" -> "*128"
                    "*60bc" -> "*121"
                    opening -> {active=true;"*256"}
                    "*608_1A_80" -> "*90 128 1 2 3 4"
                    "*608_17_FF_FF" -> "*87 0"
                    "*607" -> "*1"
                    else -> error(cmd)
                }
            },{},{_,_->})
            check(result.blocks.single().id=="S6_"+id)
            check(tx.filter{it.startsWith("*66A")}==listOf(opening))
            check(tx.takeLast(2)==listOf("*608_17_FF_FF","*607"))
        }
    }

    @Test fun isolatedMp3AndScaniaS(){
        val mp3=truckPlan("Mercedes-Benz","Actros MP3",2013)
        check(mp3.blocks().size==14)
        for(choice in mp3.blocks()){
            val step=choice.step as MiniDriverStep.Address
            val plan=requireNotNull(mp3.onlyBlock(choice))
            check(plan.current() && plan.steps(true)==listOf(step))
            check(step.profile.canReadList && !step.profile.archiveOnly)
            check(!plan.copy(extra=mp3.primary).current())
            check(truckPlan("Scania","G",2012).onlyBlock(choice)==null)
        }
        val model=CdpBtBenchProfile.SCANIA_S_ENGINE_18.models.first()
        val s=truckPlan("Scania",model,2018)
        check(s.blocks().size==28 && s.extra.size==26)
        for(choice in s.blocks()){
            val one=requireNotNull(s.onlyBlock(choice))
            check(one.current() && one.steps(true)==listOf(choice.step))
            check(choice.scaniaAddress==null)
        }
        check(MiniDriverPlan.tk4().blocks().isEmpty())
    }
    @Test fun lookupDoesNotBypassTheListOrOpenAnotherTrailer(){
        val plan=truckPlan("Mercedes-Benz","Actros MP3",2013)
        val rows=plan.primary.flatMap{MiniReadCommands.routes(it)}
        val index=listOf(MiniReadCommands.Entry(plan,rows))
        check(rows.size==14 && rows.sumOf{it.conditional.size}==29)
        for(option in plan.blocks()){
            val p=(option.step as MiniDriverStep.Address).profile
            val route=MiniReadCommands.routes(option.step).single()
            check(AddressedPrecheck.forProfile(p).query in route.commands)
            for(cmd in route.conditional){
                val hit=MiniReadCommands.find(index,cmd).single()
                check(MiniReadCommands.singleBlock(hit)?.block==option)
            }
        }
        val trailer=MiniReadCommands.trailer()
        for(i in 1..6){
            val q="*606_1_A1_0"+i
            check(MiniReadCommands.find(listOf(trailer),q).single().plan==MiniDriverPlan.trailer(false))
            check(MiniReadCommands.find(index,q).isEmpty())
        }
        check(MiniReadCommands.find(listOf(trailer),"*606_1_A1_07").isEmpty())
        check(MiniReadCommands.routes(MiniDriverStep.Trailer(true)).isEmpty())
    }
}
