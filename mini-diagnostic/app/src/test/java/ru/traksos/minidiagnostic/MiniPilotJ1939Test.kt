package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPilotJ1939Test {
    private fun vehicle(p:MiniPilotJ1939.Profile,year:Int,make:String=p.make)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(p.label)),p.label,year,null))
    @Test fun exactEquipmentPickerReadCardAndJournalEvents(){
        val profiles=MiniPilotJ1939.profiles
        assertEquals(13,profiles.size)
        assertEquals(13,profiles.map{it.make to it.label}.distinct().size)
        assertEquals(8,profiles.count{it.make=="Mack"})
        assertEquals(4,profiles.count{it.make=="International"})
        assertEquals(1,profiles.count{it.make=="SITRAK"})
        for(p in profiles){
            val maker=TruckCatalog.candidates.single{it.maker==p.make}
            assertEquals(1,maker.families.count{it==p.label})
            assertTrue(miniCatalogMakeAvailable(MiniReadBranch.NETWORK,maker))
            assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,p.make,p.label))
            assertEquals(p.years.reversed().toList(),MiniReadModels.years(p.make,p.label))
            for(year in p.years){
                val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,p.label,year,null))
                assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(p.make,p.label,year))
                assertTrue(miniCatalogYearAvailable(MiniReadBranch.NETWORK,p.make,p.label,year))
                assertFalse(miniCatalogYearAvailable(MiniReadBranch.OEM,p.make,p.label,year))
                assertTrue(MiniReadModels.routes(v).isEmpty())
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
                assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
                assertNull(MiniAutocomMatrix.card(v,listOf(CdpJ1939Route.CAN_6_14_250)))
                val read=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
                assertTrue(read.vehicleCheck.startsWith("Пилот"))
                assertEquals(1,read.lineCount)
                val route=when{
                    p.make=="International" -> CdpJ1939Route.CAN_6_14_250
                    p.make=="SITRAK" -> CdpJ1939Route.CAN_11_12_250
                    p.label.endsWith("двигатель (9 контактов)") -> CdpJ1939Route.CAN_6_14_500
                    else -> CdpJ1939Route.CAN_3_11_250
                }
                assertEquals(route,p.route)
                assertTrue(read.events().all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
                assertTrue(read.events().contains("J1939_PILOT_LINE_"+route.name))
                assertTrue(v.journalEvents().contains("SEL_YEAR_"+year))
                assertTrue(v.journalEvents().contains("SEL_MODE_J1939_NETWORK"))
                assertEquals(setOf(route),requireNotNull(read.consume(v,true,true,true,false)).routes)
                assertNull(read.consume(v,true,true,true,false))
            }
        }
        // Split engine/chassis selections and model/period evidence in logs.
        assertEquals(13,profiles.map{it.event}.distinct().size)
    }
    @Test fun invalidBuildAndConfirmationNeverSend(){
        for(p in MiniPilotJ1939.profiles){
            val v=vehicle(p,p.years.first)
            for(year in listOf(p.years.first-1,p.years.last+1)){
                val wrong=vehicle(p,year)
                assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(p.make,p.label,year))
                assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,p.make,p.label,year))
                assertNull(MiniAutocomMatrix.card(wrong,emptyList()))
                assertTrue(MiniNinePinRead.availableLines(wrong,false).isEmpty())
            }
            assertNull(MiniNinePinRead.offer(vehicle(p,p.years.first,"FAW"),false))
            assertNull(MiniNinePinRead.offer(v,true))
            assertNull(MiniAutocomMatrix.card(v.forSystem(TruckSystem.BRAKES),emptyList()))
            for(mask in 0..15){
                if(mask==7)continue
                val read=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
                assertNull(read.consume(v,mask and 1!=0,mask and 2!=0,mask and 4!=0,mask and 8!=0))
                assertNull(read.consume(v,true,true,true,false))
            }
            val changed=MiniPilotJ1939.profiles.first{it.label!=p.label}
            assertNull(requireNotNull(MiniAutocomMatrix.card(v,emptyList())).consume(
                vehicle(changed,changed.years.first),true,true,true,false))
        }
    }
    @Test fun thirdPairIsOnlyTheExplicitC7HPilot(){
        val p=MiniPilotJ1939.profiles.single{it.make=="SITRAK"}
        val v=vehicle(p,2022)
        assertEquals("BC",p.route.routeCode)
        assertEquals("11/12",p.route.pins)
        assertEquals(250,p.route.kbps)
        assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
        val read=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
        assertEquals(setOf(CdpJ1939Route.CAN_11_12_250),read.consume(v,true,true,true,false)!!.routes)
        for(model in listOf("C7H","C9H","C7H Nano+TFT")){
            val bare=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("SITRAK",listOf(model)),model,2022,null))
            assertNull(MiniNinePinRead.once(bare,false,CdpJ1939Route.CAN_11_12_250))
            assertNull(MiniNinePinRead.once(bare,false,CdpJ1939Route.CAN_11_12_500))
            assertNull(MiniAutocomMatrix.card(bare,emptyList()))
        }
    }
    @Test fun referencesAndOrdinaryMakesNeverCreateAutomaticRoute(){
        for((make,name) in listOf("Mack" to "MD","International" to "CF500","International" to "CF600",
                "DAF" to "CF","DAF" to "XF","DAF" to "XF105","SITRAK" to "C7H Nano+TFT",
                "Shacman" to "F3000","IVECO" to "Stralis")){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(name)),name,2023,null))
            assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(make,name,2023))
            assertNull(MiniAutocomMatrix.card(v,emptyList()))
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
        }
        assertNotNull(MiniPilotJ1939.reference("DAF","CF"))
        assertNotNull(MiniPilotJ1939.reference("DAF","XF105"))
        assertNull(MiniPilotJ1939.reference("Mack","MD"))
        // Existing profile must remain available, not duplicated.
        val existing=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,
            TruckCatalog.candidates.single{it.maker=="Renault Trucks"},"Premium",2010,null))
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(existing.make,existing.model,existing.year))
        assertFalse(MiniPilotJ1939.pilot(existing.make,existing.model))
    }
}
