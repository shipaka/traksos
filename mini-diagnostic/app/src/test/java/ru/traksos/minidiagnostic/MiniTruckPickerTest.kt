package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTruckPickerTest {
    private val raw=TruckCatalog.candidates.flatMap{c->c.families.map{c.maker to it}}.toSet()
    private val visible=MiniTruckPicker.candidates.flatMap{c->c.families.map{c.maker to it}}.toSet()

    @Test fun menuProjectionPreservesOriginalKeysAndOrdering(){
        assertTrue(raw.size>visible.size)
        assertTrue(raw.containsAll(visible))
        assertEquals(TruckCatalog.candidates.size,TruckCatalog.candidates.map{it.maker}.distinct().size)
        assertEquals(visible,MiniTruckPick.picker.map{it.make to it.model}.toSet())
        assertEquals(raw,MiniTruckPick.all.map{it.make to it.model}.toSet())
        for(c in MiniTruckPicker.candidates){
            assertTrue(c.families.isNotEmpty())
            val original=TruckCatalog.candidates.single{it.maker==c.maker}
            assertEquals(original.families.filter{MiniTruckPicker.exclusionReason(c.maker,it)==null},c.families)
        }
    }

    @Test fun passengerBusAndLeisureLabelsAreNotNewMenuChoices(){
        val omitted=listOf("Hummer" to "H2","Lincoln" to "Navigator","Setra" to "S309",
            "Volvo" to "B10M","Scania" to "K113","ГАЗ" to "ГАЗель City","Ford" to "Excursion",
            "Toyota" to "Land Cruiser","Fiat" to "Hymer","Mercedes-Benz" to "Adria")
        for(key in omitted){assertTrue(raw.contains(key));assertFalse(visible.contains(key))}
    }

    @Test fun commercialMixedFamiliesAndRussianTrucksRemain(){
        val keep=listOf("ГАЗ" to "ГАЗель NEXT","ГАЗ" to "ГАЗон NEXT City","КамАЗ" to "5490",
            "МАЗ" to "5440","Урал" to "4320","Ford" to "Transit","Ford Trucks" to "F-MAX",
            "Mercedes-Benz" to "Sprinter","Mitsubishi Fuso" to "Canter","Hyundai" to "HD78",
            "Hyundai" to "Porter","Toyota" to "Dyna","Nissan" to "Atlas","Nissan" to "Navara",
            "Fiat" to "Ducato","IVECO" to "Daily","Isuzu" to "NQR","Liebherr" to "Ltm",
            "JCB" to "6FT","Sany" to "Sac","Foton" to "Auman","SITRAK" to "C7H",
            "Yaxing" to "Caro","Alexander Dennis" to "Ecollect","Peugeot" to "Theault",
            "Renault Trucks" to "Theault","Mercedes-Benz" to "G300")
        for(key in keep){assertTrue("missing $key",visible.contains(key))}
    }

    @Test fun explicitMixedMakeAndFieldRouteRegressions(){
        assertTrue(("Volvo" to "FH4") in visible)
        assertFalse(("Volvo" to "B10M") in visible)
        assertTrue(("Scania" to "G") in visible)
        assertFalse(("Scania" to "K113") in visible)
        assertTrue(MiniOemCoverageIndex.status("Scania","G",2011).usable)
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status("Scania","G",2011))
        assertTrue(("HOWO" to "T7H") in visible)
        assertTrue(("SITRAK" to "T7H") in visible)
    }

    @Test fun historicalChoiceStaysValidButExcludedNewRestoreFallsBack(){
        val old=MiniLastVehicle(VehicleKind.TRUCK,"Volvo","B10M","",2001)
        assertTrue(MiniLastVehiclePolicy.valid(old))
        assertFalse(MiniTruckPicker.canRestore(old))
        val alias=MiniLastVehicle(VehicleKind.TRUCK,"Daimler","Actros","",2005)
        assertTrue(MiniLastVehiclePolicy.valid(alias))
        assertFalse(MiniTruckPicker.canRestore(alias))
        assertTrue(MiniTruckPicker.canRestore(MiniLastVehicle(VehicleKind.TRUCK,"Scania","G","",2011)))
        assertTrue(MiniTruckPicker.canRestore(MiniLastVehicle(VehicleKind.TRAILER,"Knorr-Bremse","TEBS","")))
    }

    @Test fun noOemOrSaeOfferIsLostAcrossAnySelectableYear(){
        for((make,model) in raw-visible){
            val years=MiniVehicleSeriesCatalog.validYears(make,model,MiniReadModels.years(make,model))
            for(year in years){
                assertFalse("OEM lost: $make $model $year",MiniOemCoverageIndex.status(make,model,year).usable)
                assertEquals("SAE lost: $make $model $year",MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(make,model,year))
            }
        }
    }

    @Test fun duplicateDisplayNamesRetainCanonicalModelsAndYears(){
        val pairs=listOf(
            ("Daimler" to "Actros") to ("Mercedes-Benz" to "Actros"),
            ("Daimlerchrysler" to "815") to ("Mercedes-Benz" to "815"),
            ("Mitsubishi" to "Canter") to ("Mitsubishi Fuso" to "Canter"),
            ("Ford" to "F-Max") to ("Ford Trucks" to "F-MAX"),
            ("Sinotruk" to "C7H") to ("SITRAK" to "C7H"))
        for((old,canonical) in pairs){
            assertTrue(raw.contains(old));assertFalse(visible.contains(old));assertTrue(visible.contains(canonical))
            assertEquals(MiniReadModels.years(old.first,old.second),MiniReadModels.years(canonical.first,canonical.second))
        }
    }
}
