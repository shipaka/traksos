package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniManualChoiceTest {
    private val truck=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)

    @Test fun oneTapStartsOnlyOnce(){
        val tap=MiniManualChoice(truck)
        assertTrue(tap.consume(truck,true))
        assertFalse(tap.consume(truck,true))
        assertTrue(MiniManualChoice(truck).consume(truck,true))
    }
    @Test fun reconnectionDoesNotReplay(){
        val tap=MiniManualChoice(truck)
        assertFalse(tap.consume(truck,false))
        assertFalse(tap.consume(truck,true))
    }
    @Test fun staleSelectionCannotLaunchAnotherVehicle(){
        val brand=TruckCatalog.candidates.first{it.maker=="Mercedes-Benz"}
        val other=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,"Actros MP3",2012,null)!!
        for(changed in listOf(other,null,truck.forSystem(TruckSystem.ENGINE))){
            val tap=MiniManualChoice(truck)
            assertFalse(tap.consume(changed,true))
            assertFalse(tap.consume(truck,true))
        }
    }
    @Test fun blockChoiceCannotTriggerWholeVehicleRead(){
        val block=truck.forSystem(TruckSystem.ENGINE)
        assertFalse(MiniManualChoice(block).consume(block,true))
    }

    private fun vehicle(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))

    @Test fun explicitActrosChoiceOnly(){
        for(model in listOf("Actros","Actros 3")){
            val base=vehicle("Mercedes-Benz",model,2013)
            val choice=requireNotNull(MiniVariantChoice.offer(base,false))
            assertTrue(base.addressedProfiles().isEmpty())
            assertNull(choice.confirm(base,false))
            assertNull(choice.confirm(actrosOther(),true))
            assertEquals(truck,choice.confirm(base,true))
            assertNull(MiniVariantChoice.offer(base,true))
            assertNull(MiniVariantChoice.offer(base.forSystem(TruckSystem.BRAKES),false))
        }
        assertNull(MiniVariantChoice.offer(truck,false))
        assertEquals(2012,requireNotNull(MiniVariantChoice.offer(actrosOther(),false)).exact.year)
        assertNull(MiniVariantChoice.offer(vehicle("Mercedes-Benz","Actros 4",2013),false))
    }

    private fun actrosOther()=vehicle("Mercedes-Benz","Actros",2012)

    @Test fun allDocumentedVariantsRoundTripWithoutSecondPrompt(){
        for(brand in TruckCatalog.candidates)for(model in brand.families.filter{it.endsWith(" · OBD13 напрямую")}){
            for(year in MiniReadModels.years(brand.maker,model)){
                val base=vehicle(brand.maker,model.substringBefore(" ·"),year)
                val choice=requireNotNull(MiniVariantChoice.offer(base,false))
                val exact=requireNotNull(choice.confirm(base,true))
                assertEquals(model,exact.model)
                assertNull(MiniVariantChoice.offer(exact,false))
                assertNull(MiniVariantChoice.offer(base,true))
                assertTrue(MiniReadModels.routes(base).isEmpty())
            }
        }
        assertNull(MiniVariantChoice.offer(vehicle("Volvo","FH",2019),false))
    }
}
