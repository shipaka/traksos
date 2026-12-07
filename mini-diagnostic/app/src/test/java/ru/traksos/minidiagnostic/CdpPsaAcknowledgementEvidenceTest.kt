package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpPsaAcknowledgementEvidenceTest{
    @Test fun exactObservedResponses(){
        val cases=listOf(
            Triple("*60b","*114",CdpPsaAckKind.PIN_STAGE),
            Triple("*60bc","*106",CdpPsaAckKind.RELAY_STAGE),
            Triple("*608f00_0A","*0 10",CdpPsaAckKind.TIMING_STAGE),
            Triple("*608pN","*256",CdpPsaAckKind.RECEIVE_STAGE),
            Triple("*608_81","*193 208 143",CdpPsaAckKind.ECU_START),
            Triple("*607","*1",CdpPsaAckKind.CLOSE_STAGE),
            Triple("*203","*0 1458",CdpPsaAckKind.IDLE_STATUS),
            Triple("*203","*1 1459",CdpPsaAckKind.ACTIVE_STATUS))
        for((q,a,k) in cases)assertEquals(k,CdpPsaAcknowledgementEvidence.classify(q,a))
    }
    @Test fun alternativeProfileIsNotAcceptedAsExact(){
        assertEquals(CdpPsaAckKind.DIFFERENT_REPLY,CdpPsaAcknowledgementEvidence.classify("*60b","*121"))
        assertEquals(CdpPsaAckKind.DIFFERENT_REPLY,CdpPsaAcknowledgementEvidence.classify("*203","*0 99999"))
        assertEquals(CdpPsaAckKind.NOT_PROFILE,CdpPsaAcknowledgementEvidence.classify("*201","*256"))
        assertEquals(CdpPsaAckKind.NOT_PROFILE,CdpPsaAcknowledgementEvidence.classify("*66A_0_500_7DF_000_000_0#","*256"))
    }
    @Test fun overlapCannotConfirmAck(){
        val r=CdpPsaAcknowledgementEvidence.review("TX *201\nTX *60b\nRX *114\nTX *607\nRX *1")
        assertEquals(mapOf(CdpPsaAckKind.CLOSE_STAGE to 1),r)
        assertTrue(CdpPsaAcknowledgementEvidence.review("RX *114").isEmpty())
    }
}
