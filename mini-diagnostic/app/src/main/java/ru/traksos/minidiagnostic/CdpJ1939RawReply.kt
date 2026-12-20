package ru.traksos.minidiagnostic

// Conservative offline subset of CarInterface.getCommAnswer: leading '*',
// ASCII body, terminal CR. Source reader ignores '*' anywhere; we deliberately
// reject embedded markers and extra bytes rather than merge distinct replies.
internal enum class CdpRawReplyState { WAITING, COMPLETE, INVALID }
internal class CdpJ1939RawReply {
    private val body = StringBuilder()
    private var started = false
    var state = CdpRawReplyState.WAITING
        private set
    fun feed(bytes: ByteArray): CdpRawReplyState {
        for (byte in bytes) {
            if (state != CdpRawReplyState.WAITING) {
                state = CdpRawReplyState.INVALID
                break
            }
            val b = byte.toInt() and 255
            if (!started) {
                if (b != 42) { state = CdpRawReplyState.INVALID; break }
                started = true
            } else if (b == 13) {
                state = if (body.isNotEmpty()) CdpRawReplyState.COMPLETE else CdpRawReplyState.INVALID
            } else if (b !in 32..126 || b == 42 || body.length >= 16384) {
                state = CdpRawReplyState.INVALID
                break
            } else body.append(b.toChar())
        }
        return state
    }
    fun logical(): String? = if (state == CdpRawReplyState.COMPLETE) body.toString() else null
}

// Pure offline transcript replay. Each exchange must match the next recorded TX
// exactly; never scans ahead, fills in a reply, or touches a physical port.
internal data class CdpJ1939RecordedExchange(val tx: ByteArray, val rxChunks: List<ByteArray>)
internal data class CdpJ1939ReplayReport(val session: CdpJ1939ReferenceReport,
    val consumed: Int, val total: Int, val transcriptFailure: String?)
internal object CdpJ1939RawReplay {
    fun replay(exchanges: List<CdpJ1939RecordedExchange>): CdpJ1939ReplayReport {
        var cursor = 0
        var failure: String? = if (exchanges.size > 7) "EXCHANGE_LIMIT" else null
        val session = CdpJ1939ReferenceSession.run({ frame, _ ->
            val next = exchanges.getOrNull(cursor)
            if (failure != null) null
            else if (next == null || !frame.contentEquals(next.tx)) {
                failure = "MISSING_OR_MISMATCHED_TX"
                null
            } else {
                cursor++
                val collector = CdpJ1939RawReply()
                if (next.rxChunks.size > 16386 || next.rxChunks.any { it.isEmpty() } ||
                    next.rxChunks.sumOf { it.size.toLong() } > 16386L) {
                    failure = "RX_LIMIT_OR_EMPTY_CHUNK"
                    null
                } else {
                    for (chunk in next.rxChunks) collector.feed(chunk)
                    val logical=collector.logical()
                    if(logical==null) {
                        failure="INCOMPLETE_OR_INVALID_RX"
                        null
                    } else CdpJ1939WireNumbers.forCommand(frame.toString(Charsets.US_ASCII).removeSuffix("\r"),logical)
                }
            }
        }, { failure == null })
        if (failure == null && cursor != exchanges.size) failure = "UNCONSUMED_EXCHANGES"
        return CdpJ1939ReplayReport(session,cursor,exchanges.size,failure)
    }
}
