package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFaultOverviewFilterTest {
    private val faults=listOf(
        MiniFaultSummary(MiniFaultKey("truck",TruckSystem.ENGINE,0,100,3),1,2,2,true,1),
        MiniFaultSummary(MiniFaultKey("truck",TruckSystem.ENGINE,1,100,3),1,2,2,false,1),
        MiniFaultSummary(MiniFaultKey("truck",TruckSystem.BRAKES,11,100,3),1,2,2,true,1)
    )
    private fun select(system:TruckSystem?=null,status:MiniObservedFaultStatus=MiniObservedFaultStatus.ALL,query:String="") =
        miniFilterObservedFaults(faults,system,status,query){"SPN "+it.key.spn+" FMI "+it.key.fmi+" SA "+it.key.source}

    @Test fun exactSourceAndScopeArePreserved(){
        assertEquals(3,select().size)
        assertEquals(2,select(TruckSystem.ENGINE).size)
        assertEquals(listOf(0),select(TruckSystem.ENGINE,MiniObservedFaultStatus.ACTIVE).map{it.key.source})
        assertEquals(listOf(1),select(TruckSystem.ENGINE,MiniObservedFaultStatus.STORED).map{it.key.source})
        assertEquals(listOf(11),select(query="SA 11").map{it.key.source})
    }

    @Test fun noObservationIsNotAnAllClear(){
        assertTrue(select(TruckSystem.BRAKES,MiniObservedFaultStatus.STORED).isEmpty())
        assertTrue(select(query="SPN 999").isEmpty())
        assertEquals(3,select().size)
    }

    @Test fun pagesClampAfterFilterOrRefresh(){
        assertEquals(0,miniObservedFaultPage(4,0))
        assertEquals(0,miniObservedFaultPage(4,20))
        assertEquals(1,miniObservedFaultPage(4,21))
        assertEquals(0,miniObservedFaultPage(-1,41))
        assertEquals(2,miniObservedFaultPage(2,41))
    }
}
