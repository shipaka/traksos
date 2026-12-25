package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniGenericJ1939Test {
    @Test fun noAutomaticRouteAndNoFakeVehicle(){
        assertTrue(MiniGenericJ1939.freshRoutes().isEmpty())
        assertFalse(MiniGenericJ1939.canStart(emptyList(),false,null))
        val r=CdpJ1939Route.CAN_6_14_500
        val b=CdpJ1939Route.CAN_3_11_250
        assertTrue(MiniGenericJ1939.canStart(listOf(r),true,null))
        assertTrue(MiniGenericJ1939.canStart(listOf(r,b),false,null))
        assertFalse(MiniGenericJ1939.canStart(listOf(r,b),true,null))
        assertFalse(MiniGenericJ1939.canStart(listOf(r,r),false,null))
        val v=TruckCatalog.candidates.first{it.maker=="Scania"}
        val selected=MiniSelectedRead.truck(VehicleKind.TRUCK,v,v.families.first(),2012,null)
        assertNotNull(selected)
        assertFalse(MiniGenericJ1939.canStart(listOf(r),false,selected))
    }

    @Test fun explicitMetadataDoesNotCarryModelOrAlias(){
        val r=CdpJ1939Route.CAN_11_12_250
        val journal=MiniGenericJ1939.events(setOf(r))
        assertEquals(listOf("J1939_GENERIC_V1","J1939_GENERIC_ROUTES_1"),journal)
        assertTrue(journal.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        assertFalse(journal.any{it.startsWith("SEL_")})
        assertTrue(MiniGenericJ1939.journalLabel.startsWith("GENERIC"))
        assertTrue(runCatching{MiniGenericJ1939.events(emptySet())}.isFailure)
    }

    @Test fun separateScanStateRetainsOnlyCurrentGenericAttemptOnDrop(){
        val route=CdpJ1939Route.CAN_6_14_250
        val model=MiniScanState()
        val generic=MiniScanState()
        val modelRow=MiniScanBlock("MR","Двигатель",emptyList(),true)
        val genericRow=MiniScanBlock(route.name+"/0","SA 00",emptyList(),false,responded=true)
        model.begin(null,true);model.updateNetwork(listOf(modelRow),"model")
        generic.begin(null,true);generic.updateNetwork(listOf(genericRow),"generic")
        generic.restorePreviousIfNoResponse();generic.running=false
        assertEquals(listOf(genericRow),generic.rows)
        assertEquals(listOf(modelRow),model.rows)
        val newAttempt=MiniScanState()
        newAttempt.begin(null,true);newAttempt.restorePreviousIfNoResponse()
        assertTrue(newAttempt.rows.isEmpty())
    }

    @Test fun historyClearlyLabelsGenericSession(){
        val log="START UTC_EPOCH_MS=1234 MODE=j1939pilot\n"+
            "1 EVENT ${MiniGenericJ1939.journalEvent}\n"+
            "2 END CANCELLED\n"
        assertTrue(BluetoothReadingReview.rows(log).contains(MiniGenericJ1939.journalLabel))
    }
}
