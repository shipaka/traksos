package ru.traksos.minidiagnostic

data class PassiveRxSummary(val bytes: Int, val candidateFrames: Int, val limitReached: Boolean)

// Only counts unsolicited bytes and syntactically plausible ASCII frames.
// No request/reply association, raw logging or metadata interpretation.
class AutocomPassiveRx {
    companion object { const val MAX_BYTES = 4096 }
    private val framer = AutocomReplyFramer()
    private var bytes = 0
    private var frames = 0
    val remaining: Int get() = MAX_BYTES - bytes

    fun accept(chunk: ByteArray, length: Int = chunk.size) {
        require(length in 0..chunk.size)
        val accepted = minOf(length, remaining)
        if (accepted == 0) return
        bytes += accepted
        frames += framer.feed(chunk.copyOf(accepted)).size
    }

    fun summary() = PassiveRxSummary(bytes, frames, remaining == 0)
}
