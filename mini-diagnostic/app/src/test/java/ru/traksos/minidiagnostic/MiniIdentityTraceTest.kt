package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIdentityTraceTest {
    private fun review(s:String)=MiniIdentityTrace.review(s)
    @Test fun exactDidAndPeer() {
        val r=review("0 7E8 TX 22F187\n10 7E8 RX 62F1874142")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("F187") && it.contains("4142")})
    }
    @Test fun multiplePeersSeparated() {
        val r=review("0 7E8 TX 22F187\n1 7E9 TX 22F187\n2 7E9 RX 62F18743\n3 7E8 RX 62F18744")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        val a=r.details.indexOfFirst{it.startsWith("Адрес 7E8")}
        val b=r.details.indexOfFirst{it.startsWith("Адрес 7E9")}
        assertTrue(a>=0 && b>a)
        assertTrue(r.details[a+1].endsWith("44"))
        assertTrue(r.details[b+1].endsWith("43"))
    }
    @Test fun wrongDidOrAddressNeverAccepted() {
        val r=review("0 7E8 TX 22F187\n1 7E8 RX 62F1894142")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertFalse(r.details.any{it.endsWith("4142")})
        assertEquals(AutocomRecordedOutcome.PARTIAL,review("0 7E8 TX 22F187\n1 7E9 RX 62F1874142").outcome)
    }
    @Test fun conflictingValuesNotPublished() {
        val r=review("0 7E8 TX 22F187\n1 7E8 RX 62F18741\n2 7E8 TX 22F187\n3 7E8 RX 62F18742")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any{it.contains("конфликт")})
        assertFalse(r.details.any{it.endsWith("HEX 41")||it.endsWith("HEX 42")})
    }
    @Test fun pendingDoesNotExtendOverallTimeout() {
        assertEquals(AutocomRecordedOutcome.DECODED,review("0 7E8 TX 22F187\n1 7E8 RX 7F2278\n4999 7E8 RX 62F18741").outcome)
        assertEquals(AutocomRecordedOutcome.PARTIAL,review("0 7E8 TX 22F187\n1 7E8 RX 7F2278\n5000 7E8 RX 62F18741").outcome)
    }
    @Test fun unknownAndOverlappingRequestsRejected() {
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 7E8 TX 22F190").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 7E8 TX 22F187\n1 7E8 TX 22F189").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,review("0 7E8 TX 14FFFFFF").outcome)
    }
    @Test fun routeScope() {
        val s="0 7E8 TX 22F187\n1 7E8 RX 62F18741"
        assertEquals(AutocomRecordedOutcome.DECODED,AutocomRecordedRouter.review(VehicleKind.TRAILER,
            AutocomRecordedRoute.TRAILER_SIDE,AutocomRecordedFormat.UDS_IDENTITY,s).outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRUCK,
            AutocomRecordedRoute.TRUCK_UNKNOWN,AutocomRecordedFormat.UDS_IDENTITY,s).outcome)
    }
}
