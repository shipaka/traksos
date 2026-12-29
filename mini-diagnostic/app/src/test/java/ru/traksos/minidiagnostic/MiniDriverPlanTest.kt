package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverPlanTest {
    private fun truck(make:String,model:String,year:Int)=MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!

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
        assertFalse(p.suggestSecondNetwork)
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
        assertTrue(p.suggestSecondNetwork)
        val results=MiniStepResults(p.steps(true))
        val first=MiniScanBlock("same","Блок",listOf("P0100"),true)
        val clean=first.copy(codes=emptyList())
        results.update(0,listOf(first))
        assertEquals(first.codes,results.update(0,listOf(clean)).single().codes)
        val rows=results.update(1,listOf(clean))
        assertEquals(listOf(first.codes,emptyList<String>()),rows.map{it.codes})
        assertTrue(rows.all{it.id=="same"})
        assertTrue(rows.last().title.contains(p.extra.single().title))
        assertEquals(listOf(first),MiniStepResults(p.steps(false)).update(0,listOf(first)))
        assertTrue(MiniDriverPlan.canContinue(MiniBenchResult(MiniBenchOutcome.SPP_NO_ECU_DATA,"")))
        assertTrue(p.additionalCheck.isNotBlank())
        assertNull(MiniObdVehicle.offer(truck("FAW",model,2022)))
        assertNull(MiniObdVehicle.offer(truck("FAW","J7 diesel",2023)))
    }

    @Test fun sameSeriesIsNotAnAddressAndUnlistedEngineDoesNotAddChoices(){
        val m=TruckCandidate("Scania",listOf("R","R 300","R 710"))
        val group=MiniVehicleSeriesCatalog.groups(m.maker,m.families).first{"R" in it.exactModels}
        val selected=MiniDriverPlan.candidates(m,group,2011)
        assertEquals(1,selected.count{it.chosenLine==null})
        assertEquals(1,selected.count{it.chosenLine!=null})
        assertTrue(selected.all{it.truck?.model=="R"})
        assertTrue(MiniDriverPlan.candidates(m,group.copy(exactModels=listOf("absent")),2011).isEmpty())
        val s=MiniDriverPlan.forTruck(truck("Scania","G",2012))
        assertTrue(s?.primary?.contains(MiniDriverStep.Scania)==true)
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
