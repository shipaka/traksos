package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpDtcResponseEvidenceTest {
    private val request = "*608_18_00_FF_00\r"
    @Test fun noFalseFaultFreeClaim() {
        val cases = listOf(
            "*88 0\r" to CdpDtcEvidenceState.ZERO_COUNT_CANDIDATE,
            "*88 0 1\r" to CdpDtcEvidenceState.ZERO_WITH_TRAILING_DATA,
            "*88 1\r" to CdpDtcEvidenceState.NONZERO_WITHOUT_RECORDS,
            "*88 1 83 1 19\r" to CdpDtcEvidenceState.NONZERO_UNDECODED_CANDIDATE,
            "*97 116\r" to CdpDtcEvidenceState.PARAMETER_SID_CONFLICT,
            "*127 24 120\r" to CdpDtcEvidenceState.NEGATIVE_OR_PENDING_CANDIDATE,
            "*127 25 120\r" to CdpDtcEvidenceState.UNMATCHED_NEGATIVE_CANDIDATE,
            "*121\r" to CdpDtcEvidenceState.UNEXPECTED_PREFIX,
            "*88\r" to CdpDtcEvidenceState.MISSING_COUNT_CANDIDATE,
            "*88 256\r" to CdpDtcEvidenceState.INVALID_DECIMAL_FRAME,
            "*88  0\r" to CdpDtcEvidenceState.INVALID_DECIMAL_FRAME,
            "*88 0\r*88 0\r" to CdpDtcEvidenceState.INVALID_DECIMAL_FRAME,
            "*88 0" to CdpDtcEvidenceState.INVALID_FRAME
        )
        for ((reply, expected) in cases) {
            val r = CdpDtcResponseEvidence.observe(request,reply)
            assertEquals(reply,expected,r.state)
            assertFalse(r.ecuReadVerified)
            assertFalse(r.noFaultsVerified)
        }
    }
    @Test fun countDoesNotEstablishRecordWidth() {
        assertEquals(0,CdpDtcResponseEvidence.observe(request,"*88 0\r").candidateCount)
        assertEquals(2,CdpDtcResponseEvidence.observe(request,"*88 2 17\r").candidateCount)
        assertNull(CdpDtcResponseEvidence.observe(request,"*88 0 17\r").candidateCount)
        assertEquals(CdpDtcEvidenceState.UNSUPPORTED_REQUEST,
            CdpDtcResponseEvidence.observe("*201\r","*88 0\r").state)
    }
}
