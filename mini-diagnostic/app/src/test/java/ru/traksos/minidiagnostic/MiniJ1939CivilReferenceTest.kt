package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939CivilReferenceTest {
    @Test fun ordinaryCatalogNewCivilModelsVisibleButNoAutomaticRead(){
        val added=MiniJ1939CivilReference.additions
        assertEquals(12,added.sumOf{it.families.size})
        assertEquals(3,added.count{it.maker in setOf("Dayun","Hongyan","Chenglong")})
        assertEquals(1,TruckCatalog.candidates.count{it.maker.equals("Xcmg",ignoreCase=true)})
        for(row in added){
            val maker=TruckCatalog.candidates.single{it.maker==row.maker}
            for(model in row.families){
                assertEquals(1,maker.families.count{it.equals(model,ignoreCase=true)})
                assertTrue(MiniJ1939CivilReference.selectionNote(maker.maker,model).contains("справка"))
                assertTrue(MiniJ1939CivilReference.text(maker.maker,model).contains("не подтверждает подключение"))
                val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,2023,null))
                assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
                assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,v.make,v.model,v.year))
                assertTrue(MiniReadModels.routes(v).isEmpty())
                assertNull(MiniAutocomMatrix.card(v,emptyList()))
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            }
        }
    }

    @Test fun existingExactModelsHaveNotesWithoutChangingIdentityOrClaimingRoute(){
        for((make,model) in listOf("JAC" to "N56","JAC" to "N75","JAC" to "N90","JAC" to "N120",
                "Tatra" to "Phoenix","Avia" to "D100","ГАЗ" to "ГАЗон NEXT","DAF" to "LF 45",
                "Ford Trucks" to "F-MAX","Hino" to "500")){
            val row=TruckCatalog.candidates.single{it.maker==make}
            assertEquals(1,row.families.count{it.equals(model,ignoreCase=true)})
            val entries=MiniJ1939CivilReference.forModel(make,model)
            assertFalse(entries.isEmpty())
            assertTrue(entries.all{it.sources.isNotEmpty() && it.sources.all{url->url.startsWith("https://")}})
            assertTrue(MiniJ1939CivilReference.text(make,model).contains("справка"))
        }
        assertEquals("",MiniJ1939CivilReference.selectionNote("Tatra","Force"))
        assertEquals("",MiniJ1939CivilReference.text("Tatra","Force"))
        assertTrue(MiniJ1939CivilReference.forModel("JAC","N75X").isEmpty())
        assertTrue(MiniJ1939CivilReference.forModel("JAC","N75 EV").isEmpty())
        assertTrue(MiniJ1939CivilReference.forModel("Volvo","N56").isEmpty())
    }
}
