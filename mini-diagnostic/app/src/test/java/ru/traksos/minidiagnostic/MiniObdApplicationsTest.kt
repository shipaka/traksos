package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniObdApplicationsTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))

    @Test fun everyBindingAppearsInTheDriverFlowWithItsExactEngineAndYear(){
        val apps=MiniObdApplications.applications
        val index=miniDriverIndex.entries.associate{it.key.maker to it.value}
        assertEquals(515,apps.size)
        assertEquals(81,apps.map{it.make to it.model}.distinct().size)
        for(a in apps){
            val v=truck(a.make,a.model,a.year)
            assertEquals(a,MiniObdApplications.find(v))
            assertEquals(a.profile,MiniObdVehicle.offer(v))
            assertNull(MiniObdVehicle.offer(v.forSystem(TruckSystem.BRAKES)))
            if(MiniChassisApplications.isMp3(v)){
                val plan=index.getValue(a.make).flatMap{it.plans[a.year].orEmpty()}
                    .single{it.truck==v.withActrosScan()}
                assertTrue(plan.current())
                assertTrue(plan.primary.all{it is MiniDriverStep.Address})
                assertEquals(listOf(MiniDriverStep.Engine(a.profile)),plan.extra)
                assertTrue(a.equipment in plan.additionalCheck)
                continue
            }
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

    @Test fun certifiedLightTrucksUseOneStandardReadWithYearSpecificEvidence() {
        val apps=MiniExtraApplications.applications
        assertEquals(210,apps.size)
        assertEquals(26,apps.map { it.make to it.model }.distinct().size)
        assertEquals(10,apps.map { it.make }.distinct().size)
        val models=MiniRouteCatalog.models.associateBy { it.pick }
        for(a in apps) {
            assertTrue(a.year in 2008..2022)
            val row=models.getValue(MiniTruckPick(a.make,a.model))
            val plan=row.editions.single { it.year==a.year }.plans.single { !it.requiresMaster }
            assertTrue(plan.title,plan.permitted(false))
            assertEquals(listOf(MiniDriverStep.Engine(if(a.year>=2012)MiniObdVehicle.CA_PERMANENT else MiniObdVehicle.DIAGRAM_500)),plan.steps(true))
            assertNull(plan.engineDiagram)
            assertTrue("8 500 lb" in a.equipment && "§1968.2" in a.equipment)
            val docs=MiniDiagnosticSources.forYear(a.make,a.model,a.year)
            assertTrue(docs.single { it.kind==MiniDiagnosticSources.Kind.UNITS }.url.endsWith("FEG${a.year}.pdf"))
            assertTrue(docs.any { "6 H" in it.fact && "14 L" in it.fact })
            assertTrue(docs.any { "500 кбит/с" in it.fact && "13-CCR-1968.2" in it.url })
        }
    }

    @Test fun noUsProfileAcrossMarketGapsOrBetweenTitanAndTitanXd() {
        for((make,model,year) in listOf(
            Triple("GMC","Canyon",2013),Triple("Chevrolet","Colorado",2014),
            Triple("Ford","Ranger",2018),Triple("Toyota","Tundra",2022),
            Triple("Toyota","Tacoma",2007),Triple("Ford","F-150",2023),
            Triple("Nissan","NV200",2022),Triple("Nissan","Titan",2016))) {
            val v=truck(make,"$model · США",year)
            assertNull(v.label,MiniObdVehicle.offer(v))
            assertTrue(v.label,MiniDiagnosticSources.forYear(v.make,v.model,v.year).isEmpty())
        }
        assertNull(MiniObdVehicle.offer(truck("Ford","F-150",2014)))
        assertNull(MiniObdVehicle.offer(truck("Ford","Transit Connect Wagon · США",2019)))
        assertEquals(MiniObdVehicle.US_DIESEL,MiniObdVehicle.offer(truck("Nissan","Titan · дизель США",2017)))
        assertEquals(MiniObdVehicle.CA_PERMANENT,MiniObdVehicle.offer(truck("Nissan","Titan · США",2017)))
        val before=requireNotNull(MiniObdApplications.find(truck("GMC","Canyon · США",2015)))
        val after=requireNotNull(MiniObdApplications.find(truck("GMC","Canyon · США",2016)))
        assertFalse("дизель 2.8" in before.equipment)
        assertTrue("дизель 2.8" in after.equipment)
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
