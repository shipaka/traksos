package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniVehicleSeriesCatalogTest {
    @Test fun pickerExplainsUnavailableYearWithoutChangingItsAvailability(){
        val years=MiniVehicleSeriesCatalog.years("Synthetic",MiniVehicleSeries("sample","Sample",listOf("Exact")),
            {listOf(2024,2023)},{_,year->year==2024})
        assertEquals(listOf(2024,2023),years.map{it.year})
        assertEquals(listOf(true,false),years.map{it.available})
        assertEquals(listOf("","Чтение недоступно"),years.map{it.pickerAvailabilityNote})
    }

    private val scania get()=TruckCatalog.candidates.single{it.maker=="Scania"}
    private fun group(model:String)=MiniVehicleSeriesCatalog.groupFor(scania.maker,scania.families,model)!!
    private val yearList:(String)->List<Int> = {MiniReadModels.years("Scania",it)}
    private val allowed:(String,Int)->Boolean={model,year->miniCatalogYearAvailable(MiniReadBranch.OEM,"Scania",model,year)}
    @Test fun allCatalogExactKeysSurviveExactlyOnce(){
        val input=TruckCatalog.candidates.flatMap{c->c.families.map{c.maker to it}}
        val output=TruckCatalog.candidates.flatMap{c->MiniVehicleSeriesCatalog.groups(c.maker,c.families).flatMap{g->g.exactModels.map{c.maker to it}}}
        assertEquals(2136,input.size)
        assertEquals(input.size,output.size)
        assertEquals(input.groupingBy{it}.eachCount(),output.groupingBy{it}.eachCount())
    }
    @Test fun scaniaCabSeriesAreCompactAndPreserveSeparateKeys(){
        val rows=MiniVehicleSeriesCatalog.groups(scania.maker,scania.families)
        assertTrue("Scania compact: ${rows.size}",rows.size<=12)
        val g=group("G")
        assertEquals("G-серия",g.title)
        assertEquals(g,group("G440"));assertEquals(g,group("G500"));assertEquals(g,group("G500 Euro 6 2017–2024"))
        assertEquals(g,group("G250 Euro 6 до 2017"));assertEquals(g,group("G420 Super 2022–2024"))
        assertTrue(MiniVehicleSeriesCatalog.matches(g,"G440"))
        assertFalse(MiniVehicleSeriesCatalog.matches(group("R"),"G440"))
        assertNotEquals(g,group("R"));assertNotEquals(g,group("P"))
        assertEquals("4 серия",group("114").title);assertEquals("4 серия",group("R124").title)
        assertEquals("3 серия",group("113").title)
    }
    @Test fun exactScaniaG2011IsEnabledButG440AndG500DoNotBorrowItsRoute(){
        val g=group("G")
        val rows=MiniVehicleSeriesCatalog.variants("Scania",g,2011,yearList,allowed)
        assertTrue(rows.single{it.model=="G"}.available)
        assertFalse(rows.single{it.model=="G440"}.available)
        assertFalse(rows.single{it.model=="G500"}.available)
        assertFalse(rows.any{it.model=="G500 Euro 6 2017–2024"})
        for (c in listOf("G","R","P"))for(y in 2009..2016){
            val row=MiniVehicleSeriesCatalog.variants("Scania",group(c),y,yearList,allowed).single{it.model==c}
            assertTrue("$c $y",row.available)
            val selected=MiniSelectedRead.truck(VehicleKind.TRUCK,scania,row.model,y,null)!!
            assertEquals("Scania",selected.make);assertEquals(c,selected.model);assertEquals(y,selected.year)
        }
        val exact=MiniVehicleSeriesCatalog.exactOnly(g,"G440")!!
        assertEquals(listOf("G440"),exact.exactModels)
        assertFalse(MiniVehicleSeriesCatalog.years("Scania",exact,yearList,allowed).single{it.year==2011}.available)
        assertTrue(MiniVehicleSeriesCatalog.years("Scania",exact,yearList,allowed).single{it.year==2013}.available)
        assertNull(MiniVehicleSeriesCatalog.exactOnly(g,"R440"))
        val rows2013=MiniVehicleSeriesCatalog.variants("Scania",g,2013,yearList,allowed)
        assertTrue(rows2013.single{it.model=="G440"}.available)
        assertFalse(rows2013.single{it.model=="G500"}.available)
    }
    @Test fun yearsAreNewestFirstAndOnlyExactAvailableVariantsEnableYear(){
        val rows=MiniVehicleSeriesCatalog.years("Scania",group("G"),yearList,allowed)
        assertEquals(rows.map{it.year}.sortedDescending(),rows.map{it.year})
        assertTrue(rows.single{it.year==2011}.available)
        assertFalse(rows.single{it.year==2023}.available)
        assertFalse(rows.single{it.year==2006}.available)
        val range=TruckReadChoice.years
        assertEquals((2024 downTo 2017).toList(),MiniVehicleSeriesCatalog.validYears("Scania","G500 Euro 6 2017–2024",range))
        assertEquals((2026 downTo 2024).toList(),MiniVehicleSeriesCatalog.validYears("Scania","G Euro 6 2024+",range))
        assertEquals((2016 downTo 1990).toList(),MiniVehicleSeriesCatalog.validYears("Scania","G250 Euro 6 до 2017",range))
    }
    @Test fun exactRouteSuffixesStayDistinctAndRespectTheirExistingYearBounds(){
        val volvo=TruckCatalog.candidates.single{it.maker=="Volvo"}
        val vn=MiniVehicleSeriesCatalog.groupFor(volvo.maker,volvo.families,"VN")!!
        assertTrue(vn.exactModels.size>1)
        val options=MiniVehicleSeriesCatalog.variants(volvo.maker,vn,2023,{MiniReadModels.years(volvo.maker,it)},{model,yr->miniCatalogYearAvailable(MiniReadBranch.NETWORK,volvo.maker,model,yr)})
        assertTrue(options.any{it.model=="VN"})
        assertFalse(options.any{it.model.contains("VECU4")})
        assertTrue(options.any{it.model.contains("VECU5") && it.available})
        val selected=options.single{it.model.contains("VECU5")}
        assertEquals(selected.model,MiniSelectedRead.truck(VehicleKind.TRUCK,volvo,selected.model,2023,null)?.model)
    }
}
