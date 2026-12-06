package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpReferenceProfileEvidenceTest {
    private val profile=CdpReferenceProfile("test-board-A","test-fw",BenchCaptureTransport.BLUETOOTH,
        "test-cable",AutocomRecordedRoute.TRUCK_PORT,"test-ecu","test-sw",AutocomRecordedFormat.UDS)
    private val evidence=CdpReferenceCapture(profile,true,true,true,true,true)
    @Test fun exactProfileIsOnlyRecordedMatch(){
        assertEquals(CdpReferenceResult.MATCHING_RECORDED_PROFILE,CdpReferenceProfileEvidence.compare(profile,evidence))
        for(p in listOf(profile.copy(pcbRevision="test-board-B"),profile.copy(firmware="other"),
            profile.copy(transport=BenchCaptureTransport.USB),profile.copy(cable="other"),
            profile.copy(ecuPart="other"),profile.copy(ecuSoftware="other"),
            profile.copy(protocol=AutocomRecordedFormat.J1939_DM1),
            profile.copy(route=AutocomRecordedRoute.TRAILER_FRONT))){
            assertEquals(CdpReferenceResult.DIFFERENT_PROFILE,CdpReferenceProfileEvidence.compare(p,evidence))
        }
    }
    @Test fun missingOrUnknownIdentityCannotMatch(){
        for(p in listOf(profile.copy(pcbRevision="UNKNOWN"),profile.copy(firmware=""),
            profile.copy(cable="?"),profile.copy(transport=BenchCaptureTransport.UNKNOWN),
            profile.copy(route=AutocomRecordedRoute.TRUCK_UNKNOWN),
            profile.copy(protocol=AutocomRecordedFormat.UNKNOWN),
            profile.copy(route=AutocomRecordedRoute.TRAILER_SIDE,protocol=AutocomRecordedFormat.J1939_DM1))){
            assertEquals(CdpReferenceResult.INCOMPLETE,CdpReferenceProfileEvidence.compare(p,evidence))
        }
    }
    @Test fun eachCaptureRequirementIsIndependent(){
        for(c in listOf(evidence.copy(completeInitialization=false),evidence.copy(associatedFullReply=false),
            evidence.copy(independentBusObservation=false),evidence.copy(referenceReportCompared=false),
            evidence.copy(teardownObserved=false))){
            assertEquals(CdpReferenceResult.INSUFFICIENT_CAPTURE,CdpReferenceProfileEvidence.compare(profile,c))
        }
    }
}
