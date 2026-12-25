package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFawLngTest {
    private val faw=TruckCatalog.candidates.single{it.maker=="FAW"}
    private fun vehicle(model:String,year:Int=2023,make:String="FAW")=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    @Test fun exactLngModelsThroughNetworkPickerAndReadCard(){
        assertTrue(miniCatalogMakeAvailable(MiniReadBranch.NETWORK,faw))
        assertEquals(2,faw.families.count{MiniNinePinRead.fawLabel(faw.maker,it)})
        for(model in MiniNinePinRead.fawModels){
            assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,"FAW",model))
            assertEquals(listOf(2023),MiniReadModels.years("FAW",model))
            assertTrue(miniCatalogYearAvailable(MiniReadBranch.NETWORK,"FAW",model,2023))
            assertFalse(miniCatalogYearAvailable(MiniReadBranch.OEM,"FAW",model,2023))
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,faw,model,2023,null))
            assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
            assertTrue(MiniReadModels.routes(v).isEmpty())
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
            val read=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
            assertTrue(read.vehicleCheck.contains("3H/11L, 250"))
            assertTrue(read.vehicleCheck.contains("Не дизель"))
            assertTrue(read.cableCheck.contains("3 с 3 и 11 с 11"))
            assertEquals(listOf("FAW_CA6SM4_LNG_VERIFIED","FAW_CAN2_311_250_VERIFIED"),read.events())
            val result=requireNotNull(read.consume(v,true,true,true,false))
            assertEquals(setOf(CdpJ1939Route.CAN_3_11_250),result.routes)
            assertEquals("3B",result.routes.single().routeCode)
            assertNull(read.consume(v,true,true,true,false))
        }
    }
    @Test fun noGenericModelOrWrongYearAndAllConfirmationsRequired(){
        for(model in listOf("J7","J6V","J6","J6P","JH6")){
            val v=vehicle(model)
            assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
            assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,v.make,v.model,v.year))
            assertNull(MiniAutocomMatrix.card(v,emptyList()))
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
        }
        for(model in MiniNinePinRead.fawModels){
            for(year in listOf(2021,2022,2024,2026)){
                val v=vehicle(model,year)
                assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,v.make,v.model,v.year))
                assertNull(MiniAutocomMatrix.card(v,emptyList()))
                assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
            }
            val v=vehicle(model)
            assertNull(MiniAutocomMatrix.card(v.forSystem(TruckSystem.BRAKES),emptyList()))
            assertNull(MiniNinePinRead.offer(v,true))
            assertNull(MiniNinePinRead.offer(vehicle(model,make="Foton"),false))
            for(ready in listOf(false,true))for(vehicleVerified in listOf(false,true))for(cableVerified in listOf(false,true)){
                if(ready&&vehicleVerified&&cableVerified)continue
                val read=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
                assertNull(read.consume(v,ready,vehicleVerified,cableVerified,false))
                assertNull(read.consume(v,true,true,true,false))
            }
            assertNull(requireNotNull(MiniAutocomMatrix.card(v,emptyList())).consume(v,true,true,true,true))
            assertNull(requireNotNull(MiniAutocomMatrix.card(v,emptyList())).consume(vehicle(model,2024),true,true,true,false))
        }
    }
}
