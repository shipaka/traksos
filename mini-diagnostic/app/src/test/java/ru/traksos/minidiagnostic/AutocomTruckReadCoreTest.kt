package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomTruckReadCoreTest {
    @Test fun destinationSpecificDm2() {
        val r = AutocomTruckReadCore.dm2Request(249,0)!!
        assertEquals(0x18EA00F9,r.id)
        assertEquals(listOf(0xCB,0xFE,0),r.payload)
        assertNull(AutocomTruckReadCore.dm2Request(249,255))
        assertNull(AutocomTruckReadCore.dm2Request(249,249))
        assertNull(AutocomTruckReadCore.dm2Request(254,0))
    }
    @Test fun udsReadOnly() {
        assertEquals(listOf(0x19,2,255),AutocomTruckReadCore.udsRequest(255))
        assertNull(AutocomTruckReadCore.udsRequest(0))
        assertNull(AutocomTruckReadCore.udsRequest(256))
    }
    @Test fun activeDtcExample() {
        val r = AutocomTruckReadCore.decode(TruckReadMode.J1939_ACTIVE,"00 FF 64 00 01 01 FF FF","0")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("SPN 100") && it.contains("FMI 1") })
    }
    @Test fun passiveCanExample() {
        val r = AutocomTruckReadCore.decodeCan("0 18FECA00 00 FF 64 00 01 01 FF FF")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("SPN 100") })
    }
    @Test fun noObservationIsNotEmptyDtc() {
        val r = AutocomTruckReadCore.decodeCan("0 18F00400 00")
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,r.outcome)
    }
    @Test fun wireClassificationWithFragments() {
        val r = AutocomWireReview()
        r.feed(true,"*20".toByteArray())
        r.feed(false,"*CDP+\r".toByteArray())
        r.feed(true,"A\r*668_0\r*609_0\r".toByteArray())
        val result=r.finish()
        assertFalse(result.incomplete)
        assertEquals(0,result.invalid)
        assertEquals(listOf(AutocomWireKind.UNKNOWN,AutocomWireKind.METADATA,
            AutocomWireKind.CHANNEL_CANDIDATE,AutocomWireKind.ECU_CANDIDATE),
            result.records.map { it.kind })
    }
    @Test fun invalidAndTruncatedAreDistinct() {
        val r=AutocomWireReview()
        r.feed(true,byteArrayOf(0,13))
        r.feed(true,"*608_".toByteArray())
        assertEquals(1,r.finish().invalid)
        assertTrue(r.finish().incomplete)
    }
}
