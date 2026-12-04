package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomRecordedRouterTest {
    @Test fun vehicleAndRouteMustAgree() {
        val r=AutocomRecordedRouter.review(VehicleKind.TRUCK,AutocomRecordedRoute.TRAILER_SIDE,
            AutocomRecordedFormat.KWP,"80 01 81")
        assertEquals(AutocomRecordedOutcome.REJECTED,r.outcome)
    }
    @Test fun trailerRouteDoesNotGuessTruckProtocol() {
        val r=AutocomRecordedRouter.review(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_FRONT,
            AutocomRecordedFormat.J1939_DM1,"000000000000","3")
        assertEquals(AutocomRecordedOutcome.REJECTED,r.outcome)
    }
    @Test fun sidePortAcceptsExplicitOfflineCanAndKlineFormats() {
        val formats=AutocomRecordedRouter.formats(AutocomRecordedRoute.TRAILER_SIDE)
        assertTrue(formats.contains(AutocomRecordedFormat.UDS_ISOTP))
        assertTrue(formats.contains(AutocomRecordedFormat.CAN_ENVELOPE_UDS))
        assertTrue(formats.contains(AutocomRecordedFormat.CAN_WINDOW_UDS))
        assertTrue(formats.contains(AutocomRecordedFormat.KWP_TRACE))
        assertFalse(formats.contains(AutocomRecordedFormat.J1939_DM1))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun sidePortDoesNotAutomaticallyInferProtocol() {
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,
            AutocomRecordedRouter.review(VehicleKind.TRAILER, AutocomRecordedRoute.TRAILER_SIDE,
                AutocomRecordedFormat.UNKNOWN, "5902FF12345601").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,
            AutocomRecordedRouter.review(VehicleKind.TRAILER, AutocomRecordedRoute.TRAILER_SIDE,
                AutocomRecordedFormat.J1939_DM1, "00 FF 9D 00 03 01", "3").outcome)
    }
    @Test fun unknownRouteCannotDecodeEvenValidHex() {
        val r=AutocomRecordedRouter.review(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_UNKNOWN,
            AutocomRecordedFormat.UNKNOWN,"5902FF")
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,r.outcome)
    }
    @Test fun explicitUdsPduIsDecodedForEitherKind() {
        for((kind,route) in listOf(VehicleKind.TRUCK to AutocomRecordedRoute.TRUCK_PORT,
            VehicleKind.TRAILER to AutocomRecordedRoute.TRAILER_SIDE)) {
            val r=AutocomRecordedRouter.review(kind,route,AutocomRecordedFormat.UDS,"5902FF12345601")
            assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        }
    }
    @Test fun negativeAndMalformedUdsAreNotCompleteDiagnosis() {
        val route=AutocomRecordedRoute.TRAILER_DIRECT
        assertEquals(AutocomRecordedOutcome.PARTIAL,AutocomRecordedRouter.review(VehicleKind.TRAILER,
            route,AutocomRecordedFormat.UDS,"7F1978").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRAILER,
            route,AutocomRecordedFormat.UDS,"5902FF12").outcome)
    }
    @Test fun truckDmRequiresSourceAndNeverEnablesLiveRead() {
        val route=AutocomRecordedRoute.TRUCK_PORT
        val good=AutocomRecordedRouter.review(VehicleKind.TRUCK,route,AutocomRecordedFormat.J1939_DM1,"00 FF 9D 00 03 01","3")
        assertEquals(AutocomRecordedOutcome.DECODED,good.outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRUCK,
            route,AutocomRecordedFormat.J1939_DM1,"00 FF 9D 00 03 01").outcome)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
