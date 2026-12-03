package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAutomaticGapJournalTest {
    private val route=AutocomRecordedRoute.TRUCK_PORT
    private val format=AutocomRecordedFormat.J1939_DM1
    private fun keys(outcome:AutocomRecordedOutcome,hints:List<MiniGapHint> = emptyList(),origin:MiniCaptureOrigin=MiniCaptureOrigin.AUTOCOM)=
        MiniAutomaticGapJournal.keys(VehicleKind.TRUCK,route,format,origin,outcome,hints)
    @Test fun invalidCaptureIsNotUnknownDtcOrCleanScan(){
        assertEquals(MiniGapReason.INVALID_CAPTURE,keys(AutocomRecordedOutcome.REJECTED).single().reason)
        assertEquals(MiniGapTokenKind.NONE,keys(AutocomRecordedOutcome.REJECTED).single().tokenKind)
        assertEquals(MiniGapReason.NO_OBSERVATION,keys(AutocomRecordedOutcome.UNRECOGNIZED).single().reason)
        assertTrue(keys(AutocomRecordedOutcome.DECODED).isEmpty())
    }
    @Test fun sameParserEvidenceWorksForBothAdapters(){
        val hints=listOf(MiniGapHint(MiniGapTokenKind.J1939_RECORD,"SA 0 DM1 5E0003 CM 0"))
        val a=keys(AutocomRecordedOutcome.DECODED,hints)
        val b=keys(AutocomRecordedOutcome.DECODED,hints,MiniCaptureOrigin.TRAKSOS)
        assertEquals(1,a.size)
        assertEquals(MiniGapReason.NO_DICTIONARY,a.single().reason)
        assertEquals(a.single().copy(origin=MiniCaptureOrigin.TRAKSOS),b.single())
        assertTrue(a.single().manufacturer.isEmpty())
    }
    @Test fun malformedRawAndWrongFormatCannotLeakIntoTechnicalQueue(){
        val hints=listOf(MiniGapHint(MiniGapTokenKind.J1939_RECORD,"SA 0 DM2 5E0003 CM 0"),MiniGapHint(MiniGapTokenKind.DTC,"VIN TEST"))
        assertTrue(keys(AutocomRecordedOutcome.DECODED,hints).isEmpty())
    }
    @Test fun noLiveCapabilityIsInferredForEitherAdapter(){
        for(kind in MiniAdapterKind.entries){
            assertEquals(MiniDiagnosticCapability.entries.size,MiniAdapterPolicy.capabilities(kind).size)
            assertTrue(MiniAdapterPolicy.capabilities(kind).values.all{it==MiniCapabilityEvidence.UNVERIFIED_ECU})
            assertFalse(MiniAdapterPolicy.liveReadAllowed(kind))
            assertFalse(MiniAdapterPolicy.clearAllowed(kind))
        }
    }
}
