package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniConnectionYearsTest {
    private fun v(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))
    @Test fun oneConnectionAcrossTwoControllerGenerations(){
        val volvo=TruckCatalog.candidates.single{it.maker=="Volvo"}
        for(model in listOf("VN","VAH","VHD")){
            val options=volvo.families.filter{it.startsWith("$model · ") && it.endsWith(" · OBD13 напрямую")}
            assertEquals(2,options.size)
            for(year in 2013..2024){
                val base=v("Volvo",model,year)
                val gen=if(year<2021)MiniDocumentedRoute.VN4 else MiniDocumentedRoute.VN5
                assertEquals(gen,MiniDocumentedRoute.offer(base))
                assertEquals(2013..2024,MiniReadModels.span(base))
                assertTrue(MiniReadModels.routes(base).isEmpty())
                val exact=v("Volvo",options.single{year in MiniReadModels.years("Volvo",it)},year)
                assertEquals(listOf(CdpJ1939Route.CAN_3_11_250),MiniReadModels.routes(exact))
                assertEquals(MiniConnectionYears.describe(base),MiniConnectionYears.describe(exact))
                assertTrue(exact.addressedProfiles().isEmpty())
                assertTrue(exact.journalEvents().contains("SEL_YEAR_$year"))
                assertTrue(MiniReadModels.routes(v("Volvo",options.single{it!=exact.model},year)).isEmpty())
                assertTrue(MiniReadModels.routes(exact.forSystem(TruckSystem.ENGINE)).isEmpty())
            }
            for(year in listOf(2012,2025,2026))assertNull(MiniReadModels.span(v("Volvo",model,year)))
        }
    }

    @Test fun sameNameOrSpeedCannotFillGapsOrEnableTransmission(){
        for((make,model,from,to) in listOf(
            listOf("IVECO","Daily","2016","2020"),listOf("Volvo","FH","2013","2019"))){
            val a=v(make,model,from.toInt())
            val b=v(make,model,to.toInt())
            assertNotNull(MiniConnectionYears.describe(a))
            assertNotNull(MiniConnectionYears.describe(b))
            assertNotEquals(MiniConnectionYears.describe(a),MiniConnectionYears.describe(b))
            for(year in from.toInt()+1 until to.toInt())assertNull(MiniConnectionYears.describe(v(make,model,year)))
        }
        for(vehicle in listOf(v("КамАЗ","65111",2015),v("IVECO","Daily",2014),v("FAW","J7",2023),
            v("SITRAK","C7H",2022),v("Shacman","X6000",2024),v("Volvo","FH",2019))){
            assertNotNull(MiniConnectionYears.describe(vehicle))
            assertTrue(MiniReadModels.routes(vehicle).isEmpty())
            assertNull(MiniDocumentedRoute.offer(vehicle))
            assertTrue(MiniAutoRead.resolve(vehicle,null,emptyList()) is MiniAutoRead.Blocked)
        }
    }
}
