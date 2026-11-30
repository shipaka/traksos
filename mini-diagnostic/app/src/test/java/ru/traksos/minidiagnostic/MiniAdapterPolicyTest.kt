package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAdapterPolicyTest {
    @Test fun androidScopeContainsExactlyTwoAdapters() {
        assertEquals(setOf(MiniAdapterKind.TRAKSOS,MiniAdapterKind.AUTOCOM),MiniAdapterKind.entries.toSet())
    }
    @Test fun separateBenchDrivers() {
        assertEquals(MiniAdapterCheck.OWN_BLE_BENCH,MiniAdapterPolicy.check(MiniAdapterKind.TRAKSOS))
        assertEquals(MiniAdapterCheck.AUTOCOM_SPP_BENCH,MiniAdapterPolicy.check(MiniAdapterKind.AUTOCOM))
    }
    @Test fun offlineRoutesIndependentOfAdapterSelection() {
        assertEquals(AutocomRecordedRouter.routes(VehicleKind.TRUCK),MiniAdapterPolicy.offlineRoutes(VehicleKind.TRUCK))
        assertEquals(AutocomRecordedRouter.routes(VehicleKind.TRAILER),MiniAdapterPolicy.offlineRoutes(VehicleKind.TRAILER))
    }
    @Test fun benchSupportDoesNotEnableVehicleCommands() {
        MiniAdapterKind.entries.forEach {
            assertFalse(MiniAdapterPolicy.liveReadAllowed(it))
            assertFalse(MiniAdapterPolicy.clearAllowed(it))
        }
    }
}
