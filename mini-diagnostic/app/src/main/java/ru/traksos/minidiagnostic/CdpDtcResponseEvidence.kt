package ru.traksos.minidiagnostic

// Offline parity with tools/autocom_dtc_observation.py. One independently
// associated request/reply pair; no I/O, no route inference, no command replay.
internal enum class CdpDtcEvidenceState {
    INVALID_FRAME, UNSUPPORTED_REQUEST, INVALID_DECIMAL_FRAME,
    PARAMETER_SID_CONFLICT, UNMATCHED_NEGATIVE_CANDIDATE,
    NEGATIVE_OR_PENDING_CANDIDATE, UNEXPECTED_PREFIX, MISSING_COUNT_CANDIDATE,
    ZERO_COUNT_CANDIDATE, ZERO_WITH_TRAILING_DATA, NONZERO_WITHOUT_RECORDS,
    NONZERO_UNDECODED_CANDIDATE
}
internal data class CdpDtcEvidence(val state: CdpDtcEvidenceState, val candidateCount: Int? = null) {
    val ecuReadVerified: Boolean get() = false
    val noFaultsVerified: Boolean get() = false
}

internal object CdpDtcResponseEvidence {
    private val requestPattern = Regex("\\*608_18(?:_[0-9A-Fa-f]{2}){1,32}")
    private val decimalToken = Regex("[0-9]{1,3}")
    fun observe(request: String, reply: String): CdpDtcEvidence {
        fun result(s: CdpDtcEvidenceState, n: Int? = null) = CdpDtcEvidence(s,n)
        if (request.length > 512 || reply.length > 4096 ||
            !request.endsWith('\r') || !reply.endsWith('\r'))
            return result(CdpDtcEvidenceState.INVALID_FRAME)
        val rawRequest=request.dropLast(1)
        val addressed=CdpAddressedKwpRequest.parse(rawRequest)
        val supportedAddressed=addressed!=null && addressed.family=="*608" &&
            addressed.tester==0xF2 && addressed.service()==0x18 && addressed.payload.size>=2
        if (!supportedAddressed && !requestPattern.matches(rawRequest))
            return result(CdpDtcEvidenceState.UNSUPPORTED_REQUEST)
        val body = reply.dropLast(1)
        if (!body.startsWith('*')) return result(CdpDtcEvidenceState.INVALID_DECIMAL_FRAME)
        val tokens = body.drop(1).split(' ')
        if (tokens.size !in 1..1025) return result(CdpDtcEvidenceState.INVALID_DECIMAL_FRAME)
        val fields = tokens.map {
            if (!decimalToken.matches(it)) return result(CdpDtcEvidenceState.INVALID_DECIMAL_FRAME)
            it.toInt().takeIf { n -> n in 0..255 }
                ?: return result(CdpDtcEvidenceState.INVALID_DECIMAL_FRAME)
        }
        when (fields[0]) {
            97 -> return result(CdpDtcEvidenceState.PARAMETER_SID_CONFLICT)
            127 -> return result(if (fields.size == 3 && fields[1] == 24)
                CdpDtcEvidenceState.NEGATIVE_OR_PENDING_CANDIDATE else CdpDtcEvidenceState.UNMATCHED_NEGATIVE_CANDIDATE)
            88 -> Unit
            else -> return result(CdpDtcEvidenceState.UNEXPECTED_PREFIX)
        }
        if (fields.size < 2) return result(CdpDtcEvidenceState.MISSING_COUNT_CANDIDATE)
        val n = fields[1]
        if (n == 0) return if (fields.size == 2) result(CdpDtcEvidenceState.ZERO_COUNT_CANDIDATE,0)
            else result(CdpDtcEvidenceState.ZERO_WITH_TRAILING_DATA)
        return result(if (fields.size == 2) CdpDtcEvidenceState.NONZERO_WITHOUT_RECORDS
            else CdpDtcEvidenceState.NONZERO_UNDECODED_CANDIDATE,n)
    }
}

