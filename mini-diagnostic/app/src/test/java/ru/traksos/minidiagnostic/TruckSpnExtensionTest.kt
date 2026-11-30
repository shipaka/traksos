package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckSpnExtensionTest {
    @Test fun referenceRowsAreUniqueAndSourced() {
        val rows=TruckSpnExtension.entries
        assertEquals(41,rows.size)
        assertEquals(rows.size,rows.map { it.spn }.distinct().size)
        assertTrue(rows.all { it.source.startsWith("https://") && it.scope.isNotBlank() })
    }
    @Test fun referencesRemainSeparateFromExactDiagnosis() {
        assertEquals(TruckSystem.TRANSMISSION,TruckSpnExtension.find(191)?.system)
        assertEquals(TruckSystem.AFTERTREATMENT,TruckSpnExtension.find(3251)?.system)
        assertTrue(TruckStandardReference.spn(791)!!.contains("позицию уточнить"))
        assertNull(TruckSpnExtension.find(500000))
        assertNull(TruckSpnExtension.note(null))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun existingLabelsRemainAvailable() {
        assertEquals("Давление моторного масла",TruckStandardReference.spn(100))
        assertEquals("Перепад давления на DPF",TruckStandardReference.spn(3251))
    }
    @Test fun dmPayloadUsesNewLabelWithoutClaimingManufacturerDiagnosis() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF B3 0C 03 01","0")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("Перепад давления на DPF") })
        assertTrue(r.details.any { it.contains("Источник:") })
        assertEquals(1,r.unknownCount)
    }
    @Test fun engineAndSuspensionReferencesRemainDistinct() {
        assertEquals(TruckSystem.ENGINE,TruckSpnExtension.find(157)?.system)
        assertEquals(TruckSystem.BODY,TruckSpnExtension.find(167)?.system)
        assertEquals(TruckSystem.BRAKES,TruckSpnExtension.find(1087)?.system)
        assertEquals(TruckSystem.SUSPENSION,TruckSpnExtension.find(1725)?.system)
        assertTrue(TruckSpnExtension.note(1728)!!.contains("доступность PDF"))
        assertNull(TruckSpnExtension.find(1729))
    }
    @Test fun suspensionDmReportPreservesUnconfirmedDiagnosis() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF BD 06 03 01","0")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("Давление в пневмобаллоне передней оси слева") })
        assertEquals(1,r.unknownCount)
    }
    @Test fun normalizedCaptureAlsoIncludesReference() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,"0 18FECA00 00 FF B3 0C 03 01 FF FF")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("Перепад давления на DPF") })
        assertTrue(r.details.any { it.contains("Источник:") })
        assertEquals(1,r.unknownCount)
    }
}
