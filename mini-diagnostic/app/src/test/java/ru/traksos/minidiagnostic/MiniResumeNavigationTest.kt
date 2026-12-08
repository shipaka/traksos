package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniResumeNavigationTest {
    @Test fun unopenedAdapterDoesNotInventResume(){
        assertNull(MiniWorkspacePreferences.resumeStep(MiniMobileStep.ADAPTER,false,false))
        assertEquals(MiniMobileStep.VEHICLE,MiniWorkspacePreferences.resumeStep(MiniMobileStep.ADAPTER,false,true))
    }
    @Test fun validSelectionRetainsNavigationEvenOffline(){
        for(step in listOf(MiniMobileStep.SYSTEM,MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL)){
            assertEquals(step,MiniWorkspacePreferences.resumeStep(step,true,false))
            assertEquals(MiniMobileStep.VEHICLE,MiniWorkspacePreferences.resumeStep(step,false,false))
        }
    }
    @Test fun vehicleSelectionRemainsReachable(){
        assertEquals(MiniMobileStep.VEHICLE,MiniWorkspacePreferences.resumeStep(MiniMobileStep.VEHICLE,false,false))
    }
    @Test fun resumeNeverEnablesLiveOperations(){
        assertTrue(MiniDiagnosticFunction.entries.none{it.liveAllowed()})
    }
}
