package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniMobileFlowTest {
    @Test fun truckSelectionRequiresMatchingFamily(){
        val truck=TruckCandidate("Volvo",listOf("FH"))
        assertFalse(MiniMobileFlow.canSelectSystem(VehicleKind.TRUCK,null,null))
        assertFalse(MiniMobileFlow.canSelectSystem(VehicleKind.TRUCK,truck,"FM"))
        assertTrue(MiniMobileFlow.canSelectSystem(VehicleKind.TRUCK,truck,"FH"))
        assertTrue(MiniMobileFlow.canSelectSystem(VehicleKind.TRAILER,null,null))
    }
    @Test fun trailerSystemsAreScoped(){
        val systems=MiniMobileFlow.systems(VehicleKind.TRAILER)
        assertTrue(TruckSystem.BRAKES in systems)
        assertFalse(TruckSystem.ENGINE in systems)
        assertFalse(TruckSystem.TRANSMISSION in systems)
        assertEquals(TruckSystem.entries.toList(),MiniMobileFlow.systems(VehicleKind.TRUCK))
    }
    @Test fun allFeaturesRemainLockedForLiveOperations(){
        assertEquals(6,MiniDiagnosticFunction.entries.size)
        assertTrue(MiniDiagnosticFunction.entries.none{it.liveAllowed()})
    }
    @Test fun backReturnsOneStep(){
        assertNull(MiniMobileFlow.previous(MiniMobileStep.ADAPTER))
        assertEquals(MiniMobileStep.ADAPTER,MiniMobileFlow.previous(MiniMobileStep.VEHICLE))
        assertEquals(MiniMobileStep.VEHICLE,MiniMobileFlow.previous(MiniMobileStep.SYSTEM))
        assertEquals(MiniMobileStep.SYSTEM,MiniMobileFlow.previous(MiniMobileStep.FUNCTIONS))
        assertEquals(MiniMobileStep.FUNCTIONS,MiniMobileFlow.previous(MiniMobileStep.DETAIL))
    }
}
