package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckSpnExtensionTest {
    @Test fun referenceRowsAreUniqueAndSourced() {
        val rows=TruckSpnExtension.entries
        assertTrue(rows.size > 200)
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
    @Test fun sourcedTruckSignalsAndDefParametersAreSeparate(){
        assertEquals(TruckSystem.BRAKES,TruckSpnExtension.find(597)?.system)
        assertEquals(TruckSystem.TRANSMISSION,TruckSpnExtension.find(598)?.system)
        assertEquals(TruckSystem.SUSPENSION,TruckSpnExtension.find(582)?.system)
        assertEquals(TruckSystem.AFTERTREATMENT,TruckSpnExtension.find(3516)?.system)
        assertTrue(TruckSpnExtension.find(1760)!!.source.endsWith("#page=73"))
        assertTrue(TruckSpnExtension.find(3364)!!.scope.contains("Не переносить"))
        assertNull(TruckSpnExtension.find(3411)) // bus-only door status not imported
        assertNull(TruckStandardReference.j1939Fmi(20))
        assertNull(TruckStandardReference.j1939Fmi(21))
    }
    @Test fun newParametersRemainUnconfirmedManufacturerFaults(){
        // 3364 decimal = 0x0D24; no manufacturer fault inferred.
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF 24 0D 04 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any{it.contains("Качество реагента DEF")})
        assertTrue(r.details.any{it.contains("IK0700079")})
        assertEquals("SA 3 DM1 240D04 CM 0",r.researchHints.single().token)
    }
    @Test fun newStandardSignalsHaveBoundedScopeAndUnits() {
        assertEquals(28,TruckStandardSpnSupplement.entries.size)
        assertEquals("об/мин", TruckSpnExtension.find(515)?.unit)
        assertEquals("°C", TruckSpnExtension.find(3242)?.unit)
        assertNull(TruckSpnExtension.find(793)?.unit)
        assertTrue(TruckSpnExtension.note(793)!!.contains("не причина отказа"))
        assertTrue(TruckStandardReference.spn(794)!!.contains("позицию уточнить"))
        assertNull(TruckStandardReference.spn(520296)) // OEM-private interpretation not imported
        assertNull(TruckSpnExtension.find(802)) // variant specific meaning
    }
    @Test fun newDmSignalDoesNotInventTemperatureOrRepair() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF AA 0C 03 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("Температура газов на входе DPF") })
        assertTrue(r.details.any { it.contains("Единица параметра: °C") })
        assertTrue(r.details.any { it.contains("не причина отказа") })
    }
    @Test fun normalizedCaptureAlsoIncludesReference() {
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,"0 18FECA00 00 FF B3 0C 03 01 FF FF")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("Перепад давления на DPF") })
        assertTrue(r.details.any { it.contains("Источник:") })
        assertEquals(1,r.unknownCount)
    }
    @Test fun aftertreatmentSensorLocationIsNotInferredFromSpn3250(){
        val r=checkNotNull(TruckSpnExtension.find(3250))
        assertEquals("°C",r.unit)
        assertTrue(r.label.contains("уточнить по ЭБУ"))
        assertTrue(r.scope.contains("Volvo") && r.scope.contains("Detroit"))
        assertEquals("Температура газов на входе DPF",TruckSpnExtension.find(3242)?.label)
        assertEquals("Температура на выходе DPF",TruckSpnExtension.find(3246)?.label)
    }

}
