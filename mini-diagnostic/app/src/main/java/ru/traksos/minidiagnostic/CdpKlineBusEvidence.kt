package ru.traksos.minidiagnostic

// Independent DS150E/Honda CR-V 2003 forum observation (2025).
// Vehicle-side bytes, NOT host-to-CDP commands or a generic K-Line grammar.
// No live I/O, no checksum-based claim of authenticity or safe replay.
internal enum class CdpKlineFrameState { VALID_SHAPE, INVALID_LENGTH, INVALID_CHECKSUM }
internal enum class CdpKlineEchoState { EXACT_PREFIX, ECHO_ONLY, NO_PREFIX, INCOMPLETE_OR_AMBIGUOUS }
internal data class CdpKlineEchoEvidence(val state:CdpKlineEchoState,val remaining:ByteArray)
internal object CdpKlineBusEvidence {
    // Observed Honda proprietary message hypothesis: byte 1 is total
    // length; the modulo-256 sum of every byte including checksum is zero.
    fun inspectHondaFrame(bytes:ByteArray):CdpKlineFrameState {
        if(bytes.size !in 3..255 || (bytes[1].toInt() and 255)!=bytes.size)
            return CdpKlineFrameState.INVALID_LENGTH
        return if(bytes.sumOf{it.toInt() and 255} and 255 == 0)
            CdpKlineFrameState.VALID_SHAPE else CdpKlineFrameState.INVALID_CHECKSUM
    }
    // Only for explicitly associated bounded capture in which echo is expected.
    // Preserve all RX on ambiguity; never discard by timeout or search for a suffix.
    fun separateExpectedEcho(tx:ByteArray,rx:ByteArray):CdpKlineEchoEvidence {
        if(tx.size !in 1..255 || rx.size>1024 || rx.isEmpty())
            return CdpKlineEchoEvidence(CdpKlineEchoState.INCOMPLETE_OR_AMBIGUOUS,rx.copyOf())
        val common=minOf(tx.size,rx.size)
        if((0 until common).any{tx[it]!=rx[it]})
            return CdpKlineEchoEvidence(CdpKlineEchoState.NO_PREFIX,rx.copyOf())
        if(rx.size<tx.size)
            return CdpKlineEchoEvidence(CdpKlineEchoState.INCOMPLETE_OR_AMBIGUOUS,rx.copyOf())
        if(rx.size==tx.size)
            return CdpKlineEchoEvidence(CdpKlineEchoState.ECHO_ONLY,byteArrayOf())
        return CdpKlineEchoEvidence(CdpKlineEchoState.EXACT_PREFIX,rx.copyOfRange(tx.size,rx.size))
    }
}
