package ru.traksos.minidiagnostic

// Original EOBD protocol selection, not manufacturer-specific ECU addressing.
// Static host evidence from diagnosis.dll; no native Android or physical port.
// Selection can affect VCI/vehicle state; never expose this as a live TX API.
internal enum class CdpKlineEobdMode(val selector: String) {
    AUTO("1"), SLOW("b"), FAST("c"), ISO9141("65"), ISO14230("66");
    val selectionCommand: String get() = "*652_" + selector
}
internal enum class CdpKlineEobdProtocol { ISO9141, ISO14230 }
internal enum class CdpKlineEobdState {
    SELECTED, ALREADY_CONNECTED_REPORTED, PREPARE_REJECTED,
    UNKNOWN_SELECTION, NO_RESPONSE, INCOMPLETE_TRACE
}
internal data class CdpKlineEobdObservation(val command: String, val logicalReply: String?)
internal data class CdpKlineEobdReport(val state: CdpKlineEobdState,
    val protocol: CdpKlineEobdProtocol?, val closeConfirmed: Boolean)

internal object CdpKlineEobdSelection {
    // Exact names accepted by the original EobdProtocolData CDP map.
    // Generic ISO14230 response does not distinguish fast vs slow.
    fun protocol(reply: String?): CdpKlineEobdProtocol? = when (reply) {
        "ISO 9141-2 (CARB)" -> CdpKlineEobdProtocol.ISO9141
        "ISO 14230-4 (KW2000)" -> CdpKlineEobdProtocol.ISO14230
        else -> null
    }

    // Only inspect a complete, already recorded, bounded transaction.
    // No implicit status, invented response, arbitrary command or write.
    // A close ACK is separately reported; not evidence of physical relay state.
    fun review(mode: CdpKlineEobdMode, trace: List<CdpKlineEobdObservation>): CdpKlineEobdReport {
        fun fail(state: CdpKlineEobdState, close: Boolean = false) =
            CdpKlineEobdReport(state, null, close)
        if (trace.size !in 3..4 || trace.any { (it.logicalReply?.length ?: 0) > 1024 })
            return fail(CdpKlineEobdState.INCOMPLETE_TRACE)
        if (trace[0].command != "*203" || trace[1].command != "*650" ||
            trace.last().command != "*607") return fail(CdpKlineEobdState.INCOMPLETE_TRACE)
        val closed = trace.last().logicalReply == "1"
        // Status format and cable detection semantics are outside this review.
        if (trace[0].logicalReply.isNullOrBlank()) return fail(CdpKlineEobdState.NO_RESPONSE, closed)
        val ready = trace[1].logicalReply
        if (ready == null) return fail(CdpKlineEobdState.NO_RESPONSE, closed)
        if (ready !in setOf("0","1")) {
            return if (trace.size == 3) fail(CdpKlineEobdState.PREPARE_REJECTED, closed)
                else fail(CdpKlineEobdState.INCOMPLETE_TRACE, closed)
        }
        if (trace.size != 4) return fail(CdpKlineEobdState.INCOMPLETE_TRACE, closed)
        val selection = trace[2]
        val expected = if (ready == "0") "*651" else mode.selectionCommand
        if (selection.command != expected) return fail(CdpKlineEobdState.INCOMPLETE_TRACE, closed)
        if (selection.logicalReply == null) return fail(CdpKlineEobdState.NO_RESPONSE, closed)
        val protocol = protocol(selection.logicalReply)
            ?: return fail(CdpKlineEobdState.UNKNOWN_SELECTION, closed)
        // Explicit ISO9141/14230 requests must not be relabelled as each other.
        if (ready == "1" && ((mode == CdpKlineEobdMode.ISO9141 && protocol != CdpKlineEobdProtocol.ISO9141) ||
            (mode in setOf(CdpKlineEobdMode.ISO14230,CdpKlineEobdMode.FAST) && protocol != CdpKlineEobdProtocol.ISO14230)))
            return fail(CdpKlineEobdState.UNKNOWN_SELECTION, closed)
        return CdpKlineEobdReport(if (ready == "0") CdpKlineEobdState.ALREADY_CONNECTED_REPORTED
            else CdpKlineEobdState.SELECTED, protocol, closed)
    }
}
