package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniNewCascadiaTest {
    private val label=MiniNinePinRead.NEW_CASCADIA_MODEL
    private fun vehicle(year:Int,make:String="Freightliner",model:String=label)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun offer(v:MiniSelectedRead)=requireNotNull(MiniNinePinRead.offer(v,false))

    @Test fun exactVariantUsesOnlyExisting500RouteAfterOneShotConfirmation(){
        val freightliner=TruckCatalog.candidates.single{it.maker=="Freightliner"}
        assertEquals(1,freightliner.families.count{it==label})
        assertEquals((2024 downTo 2020).toList(),MiniReadModels.years("Freightliner",label))
        for(year in 2020..2024){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,freightliner,label,year,null))
            assertTrue(MiniReadModels.routes(v).isEmpty())
            assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
            assertTrue(miniCatalogYearAvailable(MiniReadBranch.NETWORK,v.make,v.model,v.year))
            assertFalse(miniCatalogYearAvailable(MiniReadBranch.OEM,v.make,v.model,v.year))
            assertFalse(MiniNinePinRead.canSpecifyBus(v,false))
            assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            val read=offer(v)
            assertTrue(read.vehicleCheck.contains("09.09.2019"))
            assertTrue(read.vehicleCheck.contains("не 5-е поколение"))
            assertTrue(read.cableCheck.contains("C (+) с 6"))
            assertEquals(setOf(CdpJ1939Route.CAN_6_14_500),requireNotNull(read.consume(v,true,true,true,false)).routes)
            assertNull(read.consume(v,true,true,true,false))
        }
    }

    @Test fun wrongModelYearAndConfirmationDoNotOpenNetwork(){
        for(year in listOf(2019,2025,2026)){
            val v=vehicle(year)
            assertNull(MiniNinePinRead.offer(v,false))
            assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
            assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
        }
        val v=vehicle(2023)
        assertNull(MiniNinePinRead.offer(vehicle(2023,make="Kenworth"),false))
        assertNull(MiniNinePinRead.offer(vehicle(2023,model="Cascadia"),false))
        assertNull(MiniNinePinRead.offer(v.forSystem(TruckSystem.BRAKES),false))
        assertNull(MiniNinePinRead.offer(v,true))
        for(ready in listOf(false,true))for(vehicleVerified in listOf(false,true))for(cableVerified in listOf(false,true)){
            if(ready&&vehicleVerified&&cableVerified)continue
            val read=offer(v)
            assertNull(read.consume(v,ready,vehicleVerified,cableVerified,false))
            assertNull(read.consume(v,true,true,true,false))
        }
        assertNull(offer(v).consume(vehicle(2024),true,true,true,false))
        assertNull(offer(v).consume(v,true,true,true,true))
    }
}
