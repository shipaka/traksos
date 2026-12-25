package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckStandardReferenceTest {
    @Test fun revisionBoundariesRemainConservative() {
        assertNotNull(TruckStandardReference.j1939Fmi(15))
        assertNull(TruckStandardReference.j1587Fmi(15))
        assertNull(TruckStandardReference.j1587Fmi(10))
        assertNull(TruckStandardReference.j1939Fmi(20))
        assertNull(TruckStandardReference.j1939Fmi(21))
        assertNull(TruckStandardReference.j1939Fmi(30))
        assertNotNull(TruckStandardReference.j1939Fmi(31))
        assertNull(TruckStandardReference.j1939Fmi(-1))
        assertNull(TruckStandardReference.spn(524287))
    }
    @Test fun allFiveBitFmiValuesHaveExplicitReferenceStatus() {
        val refs = (0..31).map { TruckStandardReference.fmiReference(it)!! }
        assertEquals(21, refs.count { it.status == TruckStandardReference.FmiStatus.DEFINED })
        assertEquals(2, refs.count { it.status == TruckStandardReference.FmiStatus.REVISION_DEPENDENT })
        assertEquals(9, refs.count { it.status == TruckStandardReference.FmiStatus.RESERVED })
        assertNull(TruckStandardReference.fmiReference(-1))
        assertNull(TruckStandardReference.fmiReference(32))
        assertNull(TruckStandardReference.j1939Fmi(20))
        assertNull(TruckStandardReference.j1587Fmi(21))
    }
    @Test fun referenceDoesNotChangeUnknownDiagnosisCount() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00FF64000301FFFF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(1,r.unknownCount)
        assertEquals("00FF64000301FFFF",r.rawHex)
        assertTrue(r.details.any { it.contains("Давление моторного масла") && it.contains("Повышенное напряжение") })
    }
    @Test fun legacyIdsNotReinterpretedAsSpn() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.J1587,"80 C2 02 05 23 94")
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("PID 5") && it.contains("Повышенное напряжение") })
    }
}
