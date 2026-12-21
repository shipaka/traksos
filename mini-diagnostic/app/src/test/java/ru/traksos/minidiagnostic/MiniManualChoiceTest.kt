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
}
