package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniObdApplicationsTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))

    @Test fun everyBindingAppearsInTheDriverFlowWithItsExactEngineAndYear(){
        val apps=MiniObdApplications.applications
        val index=miniDriverIndex.entries.associate{it.key.maker to it.value}
        assertEquals(275,apps.size)
        assertEquals(45,apps.map{it.make to it.model}.distinct().size)
        for(a in apps){
            val v=truck(a.make,a.model,a.year)
            assertEquals(a,MiniObdApplications.find(v))
            assertEquals(a.profile,MiniObdVehicle.offer(v))
            assertNull(MiniObdVehicle.offer(v.forSystem(TruckSystem.BRAKES)))
            val plans=index.getValue(a.make).filter{a.model in it.group.exactModels}
                .flatMap{it.plans[a.year].orEmpty()}.filter{it.truck==v}
            assertEquals(v.label,1,plans.size)
            val plan=plans.single()
            assertTrue(plan.current())
            assertEquals(v.label,listOf(MiniDriverStep.Engine(a.profile)),plan.steps(false))
            assertTrue(v.label,a.equipment in plan.requirement)
            val paired=a.profile==MiniObdVehicle.MACK_V4 ||
                (a.profile==MiniObdVehicle.VOLVO_V5 && (a.model in setOf("VN","VHD","VAH") ||
                    (a.model=="VNL" && a.year>=2022)))
            if(paired)assertEquals(listOf(MiniDriverStep.Network(CdpJ1939Route.CAN_3_11_250,
                requireNotNull(MiniSelectedSae.offer(v)).scope)),plan.extra)
            else assertTrue(plan.extra.isEmpty())
            assertEquals(paired,MiniProtocolSearch.paired(plan))
        }
        val obd=index.mapValues { (_,groups)->groups.count{group->
            group.plans.values.flatten().any{p->p.steps(true).any{it is MiniDriverStep.Engine}}
        }}.filterValues{it>0}
        println("DRIVER_OBD_GROUPS "+obd)
        println("OBD_APPLICATIONS "+apps.groupingBy{it.make}.eachCount())
    }

    @Test fun exactLabelAndYearOnly(){
        for((m,f,y) in listOf(
                Triple("ГАЗ","ГАЗель NEXT",2017),Triple("Урал","4320",2017),
                Triple("Scania","G",2011),Triple("Volvo","FH4",2019),
                Triple("Volvo","VNR Electric",2023),Triple("Volvo","VNM",2023),
                Triple("Volvo","VNL · VECU4 · OBD13 напрямую",2023),
                Triple("Volvo","VHD · Cummins",2023),Triple("Mack","Anthem",2017),
                Triple("Mack","LR",2014),Triple("Mack","Granite · газ",2019),
                Triple("IVECO","Daily 50C",2012),Triple("IVECO","Daily",2007),
                Triple("Ford","Transit",2011),Triple("Ford","Transit Connect",2007),
                Triple("Mercedes-Benz","eSprinter",2010),Triple("Mercedes-Benz","Sprinter",2001),
                Triple("Renault Trucks","Master",2010),Triple("Citroën","Jumper",2010),
                Triple("Peugeot","Boxer",2013),Triple("Fiat","Ducato",2013))){
            assertNull("$m / $f / $y",MiniObdVehicle.offer(truck(m,f,y)))
        }
    }

    @Test fun noAdditionalTransportKeysInExistingBranchCatalogues(){
        for(make in MiniTruckPicker.candidates){
            val driver=MiniObdApplications.driverChoice(make)
            assertEquals(make.families,driver.families.take(make.families.size))
            assertEquals(driver,MiniObdApplications.driverChoice(driver))
            for(model in driver.families.drop(make.families.size)){
                assertTrue(MiniObdApplications.hasModel(make.maker,model))
                assertNull(MiniTruckPicker.exclusionReason(make.maker,model))
            }
        }
    }
}
