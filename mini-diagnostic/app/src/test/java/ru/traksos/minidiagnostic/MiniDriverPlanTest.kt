package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverPlanTest {
    private fun truck(make:String,model:String,year:Int)=MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!

    @Test fun documentedEngineSpeedsAreIndependentChoices(){
        val variants=MiniEngineNetwork.entries.filterNot{it.typeOne}
        assertEquals(13,variants.size)
        val lines=setOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
        for(r in variants){
            val groups=miniDriverIndex.entries.single{it.key.maker==r.make}.value
            val plans=groups.flatMap{it.plans.values.flatten()}.filter{it.truck?.model==r.model}
            assertEquals(r.model,lines,plans.mapNotNull{it.selectedLine}.toSet())
            for(p in plans){
                val v=requireNotNull(p.truck)
                assertNull(MiniDriverPlan.forTruck(v))
                val step=p.steps(true).single() as MiniDriverStep.Network
                assertTrue(p.current() && step.route.label in p.modelLabel)
                val prefix=step.route.name+"/"
                val row=MiniScanBlock(prefix+"11","",emptyList(),true)
                val skip=listOf(row.copy(refused=true),row.copy(responded=false),row.copy(id=prefix+"254"),
                    row.copy(id=prefix+"011"),row.copy(id=lines.single{it!=step.route}.name+"/11"))
                assertNull(MiniJ1939SourceGuide.details(p,skip))
                val details=requireNotNull(MiniJ1939SourceGuide.details(p,skip+row+row+row.copy(id=prefix+"238")))
                assertEquals(2,details.lines().count{it.startsWith("SA ")})
                assertTrue("Тахограф" in details && "0x0B" in details && "ABS" in details)
                assertTrue("*608V00_FE_CA" in details && "*608V00_FE_CB" in details)
                assertEquals(10,details.lines().count{"*608V" in it})
                val events=MiniFieldNetwork.events(p,step)
                assertEquals(listOf("SELECTED_SAE_LINE_"+step.route.name),events.filter{it.startsWith("SELECTED_SAE_LINE_")})
                assertFalse(p.copy(primary=listOf(step.copy(route=CdpJ1939Route.CAN_3_11_250))).current())
                assertFalse(p.copy(extra=listOf(step)).current())
                assertFalse(p.copy(truck=v.forSystem(TruckSystem.BRAKES)).current())
            }
        }
    }

    @Test fun separateVehicleAndAdapterPairs(){
        fun choices(make:String,model:String)=miniDriverIndex.entries.filter{it.key.maker==make}
            .flatMap{it.value}.flatMap{it.plans.values.flatten()}.filter{it.truck?.model==model}
        val x=choices("Shacman","X6000")
        assertEquals(3,x.map{it.modelLabel}.distinct().size)
        for(p in x){
            val step=p.steps(true).single() as MiniDriverStep.Network
            assertTrue(p.current())
            assertTrue(MiniFieldNetwork.events(p,step).contains("SELECTED_SAE_LINE_"+step.route.name))
            assertEquals(step.route==CdpJ1939Route.CAN_6_14_250,"2/10" in p.requirement)
            assertFalse(p.copy(extra=listOf(step)).current())
        }
        for((make,model) in listOf("Kenworth" to "T680","Kenworth" to "T880","Peterbilt" to "579")){
            val plans=choices(make,model)
            val second=plans.filter{it.modelLabel.contains("F/G")}
            assertTrue(model,second.isNotEmpty())
            for(p in second){
                assertTrue(requireNotNull(p.truck).year>=2017)
                assertTrue(plans.any{it.truck==p.truck && "C/D" in it.modelLabel})
                val step=p.steps(true).single() as MiniDriverStep.Network
                assertEquals(CdpJ1939Route.CAN_6_14_250,step.route)
                assertTrue("PACCAR_FG_614_VERIFIED" in MiniFieldNetwork.events(p,step))
                assertFalse(p.copy(primary=listOf(step.copy(route=CdpJ1939Route.CAN_6_14_500))).current())
            }
        }
        assertTrue(choices("Freightliner","Cascadia").filter{it.selectedLine!=null}
            .map{it.selectedLine}.distinct().size==2)
    }

    @Test fun cascadiaOpenKeepsMidSeparateFromSourceAddress(){
        val plans=miniDriverIndex.entries.filter{it.key.maker=="Freightliner"}
            .flatMap{it.value}.flatMap{it.plans.values.flatten()}.filter{it.truck?.model=="Cascadia"}
        val open=plans.first{it.selectedLine==CdpJ1939Route.CAN_6_14_250}
        val high=plans.first{it.selectedLine==CdpJ1939Route.CAN_6_14_500}
        fun row(sa:Int)=MiniScanBlock("CAN_6_14_250/"+sa,"",emptyList(),true)
        val skip=listOf(row(12),row(15),row(128),row(254),row(3).copy(refused=true),
            row(11).copy(responded=false),row(1).copy(id="CAN_6_14_500/1"))
        assertNull(MiniFieldNetwork.cascadiaReport(open,skip))
        assertNull(MiniFieldNetwork.cascadiaReport(high,listOf(row(1).copy(id="CAN_6_14_500/1"))))
        val rows=listOf(0,1,3,11,23,25,28,33,37,40,42,49,58,71,75,76,232).map{row(it)}
        val report=requireNotNull(MiniFieldNetwork.cascadiaReport(open,rows+rows+skip))
        assertEquals(17,report.lines().count{it.startsWith("SA ")})
        assertTrue("SA 232 (0xE8) · Контроль полосы" in report && "MID 232" !in report)
        assertTrue("MID 249 (через CGW)" in report && "MID 136" in report)
    }

    @Test fun internationalDriversChooseOneVerifiedPair(){
        val groups=miniDriverIndex.entries.single{it.key.maker=="International"}.value
        val plans=groups.flatMap{it.plans.values.flatten()}.filter{it.international!=null}
        val lines=setOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250)
        assertEquals(10,plans.map{it.truck?.model}.distinct().size)
        for((vehicle,choices) in plans.groupBy{it.truck}){
            assertEquals(lines,choices.map{it.selectedLine}.toSet())
            for(p in choices){
                val step=p.steps(true).single() as MiniDriverStep.Network
                val intl=requireNotNull(p.international)
                assertTrue(intl.feature in p.requirement)
                assertTrue("IK0800445" in requireNotNull(MiniConnectionSourceNote.note(p)))
                val events=MiniFieldNetwork.events(p,step)
                assertTrue(events.containsAll(intl.events()))
                assertEquals(listOf("SELECTED_SAE_LINE_"+step.route.name),events.filter{it.startsWith("SELECTED_SAE_LINE_")})
                val other=lines.single{it!=step.route}
                assertFalse(p.copy(primary=listOf(step.copy(route=other))).current())
                assertFalse(p.copy(truck=requireNotNull(vehicle).forSystem(TruckSystem.BRAKES)).current())
                val row=MiniScanBlock(step.route.name+"/11","",emptyList(),true)
                val ignored=listOf(row.copy(id=other.name+"/3"),row.copy(refused=true),row.copy(responded=false))
                assertNull(MiniFieldNetwork.internationalReport(p,ignored))
                val report=requireNotNull(MiniFieldNetwork.internationalReport(p,ignored+row))
                assertFalse("возможно" in requireNotNull(MiniJ1939SourceGuide.details(p,listOf(row))))
                assertTrue("0x0B" in report && "ABS" in report && "TCM" !in report)
                val addresses=listOf(41,42,51,61,74,76,85,132,139,142,150,160,167,172,209,232,239,249,55,58,151,233,254,255,160)
                val labels=requireNotNull(MiniFieldNetwork.internationalReport(p,
                    addresses.map{row.copy(id=step.route.name+"/"+it)}))
                val phase2=intl.feature=="0508097"
                val rear=phase2 && step.route==CdpJ1939Route.CAN_3_11_250
                assertEquals(22,labels.lines().count{it.startsWith("SA ")})
                assertEquals(phase2,"LCM" in labels)
                assertEquals(rear,"Задний климатический блок" in labels)
                assertEquals(2+listOf(phase2,rear).count{!it},labels.lines().count{"Назначение уточняется" in it})
                assertTrue("SA 160 (0xA0) · Радар WABCO OnGuard" in labels)
                assertTrue("SA 61 (0x3D) · Дозирование реагента DCU" in labels)
                assertTrue("SA 85 (0x55) · Очистка выхлопа ACM" in labels)
            }
        }
        assertNull(MiniInternationalRead.offer(truck("International","9900i",2019),false))
    }

    @Test fun x3000OneLinePerSetup(){
        val plans=miniDriverIndex.entries.single{it.key.maker=="Shacman"}.value
            .flatMap{it.plans.values.flatten()}.filter{it.x3000}
        val lines=setOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
        val byModel=plans.groupBy{requireNotNull(it.truck).model}
        assertEquals(setOf("X3000","SX32586V384","SX32586V385","SX33186V366"),byModel.keys)
        for(group in byModel.values){
            assertEquals(lines,group.map{it.selectedLine}.toSet())
            for(p in group){
                assertEquals(2023,requireNotNull(p.truck).year)
                assertTrue("не подтверждены" in requireNotNull(MiniConnectionSourceNote.note(p)))
                val step=p.steps(true).single() as MiniDriverStep.Network
                assertTrue("1/9" in p.modelLabel && "EDC17CV44" in p.requirement)
                assertTrue("SELECTED_SAE_LINE_"+step.route.name in MiniFieldNetwork.events(p,step))
                assertFalse(p.copy(extra=listOf(step)).current())
            }
        }
    }

    @Test fun volvoSourceIsNotAnInternationalAddress(){
        fun profile(year:Int):MiniDriverPlan{
            val label=requireNotNull(MiniReadModels.exactLabel(truck("Volvo","VN",year)))
            return requireNotNull(MiniDriverPlan.forTruck(truck("Volvo",label,year)))
        }
        val p=profile(2023)
        assertTrue("3H/11L" in requireNotNull(MiniConnectionSourceNote.note(p)))
        assertNull(MiniConnectionSourceNote.note(profile(2019)))
        val row=MiniScanBlock(MiniDocumentedRoute.VN5.line.name+"/17","",emptyList(),true)
        val ignored=listOf(row.copy(refused=true),row.copy(responded=false),row.copy(id="OBD_ENGINE"))
        assertNull(MiniFieldNetwork.volvoReport(p,ignored))
        assertNull(MiniFieldNetwork.volvoReport(profile(2019),listOf(row)))
        val addresses=listOf(0,3,5,11,15,17,23,42,47,61)
        val rows=addresses.map{row.copy(id=row.id.substringBefore('/')+"/"+it)}
        val report=requireNotNull(MiniFieldNetwork.volvoReport(p,rows+rows))
        assertEquals(10,report.lines().count{it.startsWith("SA ")})
        assertTrue("0x11) · Блок автомобиля VECU" in report && "0x3D) · Очистка выхлопа ACM" in report)
    }

    @Test fun noManualAccessFromSubscriptionAlone(){
        assertFalse(MiniMasterAccess.permits(false,true,true,100,101))
        assertFalse(MiniMasterAccess.permits(true,false,true,100,101))
        assertFalse(MiniMasterAccess.permits(true,true,false,100,101))
        assertFalse(MiniMasterAccess.permits(true,true,true,100,100))
        assertFalse(MiniMasterAccess.permits(true,true,true,0,100))
        assertTrue(MiniMasterAccess.permits(true,true,true,100,101))
    }

    @Test fun readOnlyQueueStopsOnUncertainSessionOrCancellation(){
        val ok=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"")
        assertTrue(MiniDriverPlan.canContinue(ok))
        assertFalse(MiniDriverPlan.canContinue(ok.copy(transportIssue=true)))
        assertFalse(MiniDriverPlan.canContinue(ok.copy(journalIssue=true)))
        assertFalse(MiniDriverPlan.canContinue(ok.copy(outcome=MiniBenchOutcome.CANCELLED)))
        val refused=ok.copy(outcome=MiniBenchOutcome.FAILED)
        assertFalse(MiniDriverPlan.canContinue(refused))
        assertTrue(MiniDriverPlan.canContinue(refused.copy(addressedCleanRefusal=true)))
        assertFalse(MiniDriverPlan.canContinue(refused.copy(addressedCleanRefusal=true,journalIssue=true)))
    }

    @Test fun addressedAndObdAreDistinctAndNoSystemCanWidenItsScope(){
        val v=truck("Mercedes-Benz","Actros MP3",2013)
        val p=requireNotNull(MiniDriverPlan.forTruck(v))
        assertTrue(p.current())
        assertNull(MiniDriverPlan.forTruck(v.forSystem(TruckSystem.BRAKES)))
        assertTrue(p.primary.any{it is MiniDriverStep.Address})
        val addressed=p.primary.filterIsInstance<MiniDriverStep.Address>()
        assertEquals(v.withActrosScan().addressedProfiles().sortedByDescending{it.canReadList},addressed.map{it.profile})
        assertEquals(14,addressed.count{it.profile.canReadList})
        assertEquals(2,addressed.count{it.operation().checkOnly})
        addressed.forEach{step->
            val op=step.operation()
            assertTrue(op.precheck)
            assertEquals(step.profile.canReadList,op.verifyRefusalIdle)
            assertTrue(requireNotNull(p.truck).journalEvents(step.profile,op.checkOnly).contains(
                if(op.checkOnly)"SEL_MODE_ADDRESSED_LINK" else "SEL_MODE_ADDRESSED_LIST"))
        }
        assertEquals(p.primary,p.steps(false))
        assertEquals(MiniDriverStep.Engine(MiniObdVehicle.ACTROS),p.steps(true).last())
        assertFalse(p.copy(primary=emptyList()).current())
        assertNull(MiniDriverPlan.forTruck(truck("Unknown","Unlisted",2013)))
    }

    @Test fun separateLNGConnectionsAreNeverInferredForDiesels(){
        val model="J7 · LNG CA6SM4-53E61 · J1939 CAN2"
        val p=requireNotNull(MiniDriverPlan.forTruck(truck("FAW",model,2023)))
        assertEquals(listOf(MiniDriverStep.Engine(MiniObdVehicle.FAW_J7)),p.steps(false))
        assertTrue(p.extra.single() is MiniDriverStep.Network)
        assertTrue(p.additionalCheck.isNotBlank())
        assertNull(MiniObdVehicle.offer(truck("FAW",model,2022)))
        assertNull(MiniObdVehicle.offer(truck("FAW","J7 diesel",2023)))
    }

    @Test fun sameSeriesIsNotAnAddressAndUnlistedEngineDoesNotAddChoices(){
        val m=TruckCandidate("Scania",listOf("R","R 300","R 710"))
        val group=MiniVehicleSeriesCatalog.groups(m.maker,m.families).first{"R" in it.exactModels}
        val selected=MiniDriverPlan.candidates(m,group,2011)
        assertTrue(selected.size<=1)
        assertTrue(MiniDriverPlan.candidates(m,group.copy(exactModels=listOf("absent")),2011).isEmpty())
        val s=MiniDriverPlan.forTruck(truck("Scania","G",2012))
        assertTrue(s?.primary?.contains(MiniDriverStep.Scania)==true)
        assertTrue("5H/9L" in requireNotNull(MiniConnectionSourceNote.note(requireNotNull(s))))
        assertFalse(s!!.steps(true).any{it is MiniDriverStep.Network})
    }

    @Test fun everyDisplayedMakeHasARealPlanAndEveryVariantChangesTheCheck(){
        val index=miniDriverIndex
        assertTrue(index.keys.any{it.maker=="Scania"})
        assertTrue(index.keys.any{it.maker=="Mercedes-Benz"})
        for((make,groups) in index){
            assertTrue(groups.isNotEmpty())
            for(group in groups){
                assertTrue(group.plans.isNotEmpty())
                for((year,options) in group.plans){
                    assertTrue(options.isNotEmpty())
                    assertEquals(options.size,options.distinctBy{listOf(it.primary,it.extra,it.requirement,it.additionalCheck)}.size)
                    for(p in options){
                        assertTrue(p.current())
                        assertTrue(p.primary.isNotEmpty())
                        assertEquals(make.maker,p.truck?.make)
                        assertEquals(year,p.truck?.year)
                        assertTrue(requireNotNull(p.truck).model in group.group.exactModels)
                        assertEquals(p.additionalCheck.isNotBlank(),p.extra.isNotEmpty())
                    }
                }
            }
        }
        println("DRIVER_CATALOG "+index.entries.joinToString { it.key.maker+"="+it.value.size })
    }

    @Test fun trailerReaderDoesNotExpandIntoTruckOrWrongSupplier(){
        for(wabco in listOf(true,false)){
            val p=MiniDriverPlan.trailer(wabco)
            assertTrue(p.current())
            assertNull(p.truck)
            assertEquals(listOf(MiniDriverStep.Trailer(wabco)),p.steps(true))
        }
    }
}
