package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939CivilReferenceTest {
    @Test fun connectorCodeDoesNotDefineASharedTruckRoute(){
        fun note(model:String)=MiniJ1939CivilReference.text("Shacman",model)
        assertTrue(note("F3000").contains("SX3225"))
        assertTrue(note("F3000").contains("J1939 и J1708"))
        assertTrue(note("M3000").contains("1.35/1.34"))
        for(model in listOf("H3000","L3000")){
            assertTrue(note(model).contains("X205"))
            assertFalse(note(model).contains("6/14"))
        }
        assertFalse(note("M3000S").contains("1.35/1.34"))
        assertTrue(note("X5000").contains("C-CAN 250"))
        assertTrue(note("X6000").contains("J1939-73"))
        assertTrue(note("X6000").contains("12/13 отсутствует в Mini"))
        assertTrue(note("M3000").contains("1.35 — CAN H, 1.34 — CAN L"))
        assertFalse(note("H3000").contains("1.35"))
    }

    @Test fun ordinaryCatalogNewCivilModelsVisibleButNoAutomaticRead(){
        val added=MiniJ1939CivilReference.additions
        assertEquals(17,added.sumOf{it.families.size})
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
    @Test fun russianMarketSourceEvidenceInOrdinaryModelSelection() {
        val expected=listOf("КамАЗ" to "54901","КамАЗ" to "К5","КамАЗ" to "Компас 9","КамАЗ" to "Компас 12",
            "КамАЗ" to "5490","КамАЗ" to "5490 NEO дизель","МАЗ" to "5440C","МАЗ" to "5440","МАЗ" to "6430",
            "МАЗ" to "6430E","ГАЗ" to "ГАЗель Бизнес","ГАЗ" to "ГАЗель NEXT","Foton" to "Auman",
            "Foton" to "Auman EST-M","Foton" to "EST M","Foton" to "Aumark","Shacman" to "F3000",
            "Shacman" to "X6000","SITRAK" to "C7H","SITRAK" to "C7H Nano+TFT","JMC" to "Carrying",
            "JMC" to "Carrying Plus","JMC" to "N720", "FAW" to "J6", "FAW" to "J7",
            "FAW" to "J7 · LNG CA6SM4-53E61 · J1939 CAN2", "FAW" to "J6V · LNG CA6SM4 · J1939 CAN2",
            "Dongfeng" to "DFL5318A", "Dongfeng" to "DFL3250A2", "МАЗ" to "5440С5", "МАЗ" to "5440С9", "МАЗ" to "6430С9")
        for((make,model) in expected){
            val row=TruckCatalog.candidates.single{it.maker==make}
            assertEquals("$make/$model",1,row.families.count{it.equals(model,ignoreCase=true)})
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,row,model,2023,null))
            assertEquals(model,v.model)
            assertFalse(MiniJ1939CivilReference.forModel(v.make,v.model).isEmpty())
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote(v.make,v.model))
            assertTrue(MiniJ1939CivilReference.text(v.make,v.model).contains("не подтверждает подключение"))
        }
        assertTrue(MiniJ1939CivilReference.text("КамАЗ","54901").contains("DM1/DM2 подтверждены для семейства ЭБУ M240"))
        assertTrue(MiniJ1939CivilReference.text("КамАЗ","Компас 9").contains("ISF3.8S5154"))
        assertFalse(MiniJ1939CivilReference.text("КамАЗ","Компас 9").contains("ISF3.8S5168"))
        assertTrue(MiniJ1939CivilReference.text("КамАЗ","Компас 12").contains("ISF3.8S5168"))
        assertTrue(MiniJ1939CivilReference.text("Foton","Auman EST-M").contains("противоречиво"))
        assertTrue(MiniJ1939CivilReference.text("Shacman","F3000").contains("J1939 и J1708"))
        assertTrue(MiniJ1939CivilReference.text("Shacman","X6000").contains("UDS on CAN"))
        assertTrue(MiniJ1939CivilReference.text("SITRAK","C7H").contains("H11=KC/L12=KD"))
        for((make,model) in listOf("Foton" to "eAUMAN","Foton" to "Aumark S","КамАЗ" to "Компас 5",
            "Shacman" to "F2000","HOWO" to "C7H","SITRAK" to "C9H","JMC" to "N800")) {
            assertTrue("$make/$model",MiniJ1939CivilReference.forModel(make,model).isEmpty())
        }
        // A new narrow, secondary diagram reference changes the prior negative
        // only for Gazelle NN, not NEXT or other variants; it does not authorize a route.
        assertTrue(MiniJ1939CivilReference.forModel("ГАЗ","Газель NN").any{it in MiniCivilOemReferenceNext.entries})
        assertTrue(MiniJ1939CivilReference.forModel("ГАЗ","Газель NEXT").none{it in MiniCivilOemReferenceNext.entries})
        val row=TruckCatalog.candidates.single{it.maker=="ГАЗ"}
        val model=row.families.single{it.equals("Газель NN",ignoreCase=true)}
        val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,row,model,2023,null))
        assertTrue(MiniReadModels.routes(v).isEmpty())
        assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(v.make,v.model,v.year))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun fiveAddedExactLabelsRemainReferenceOnlyAcrossAllYears() {
        val added=listOf("Dongfeng" to "DFL5318A","Dongfeng" to "DFL3250A2","МАЗ" to "5440С5","МАЗ" to "5440С9","МАЗ" to "6430С9")
        for((make,model) in added){
            val row=TruckCatalog.candidates.single{it.maker==make}
            assertEquals(1,row.families.count{it==model})
            for(year in 2000..2026){
                val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,row,model,year,null))
                assertEquals("$make/$model/$year",MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(make,model,year))
                assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,make,model,year))
                assertTrue(MiniReadModels.routes(v).isEmpty())
                assertNull(MiniAutocomMatrix.card(v,emptyList()))
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            }
        }
    }
}
