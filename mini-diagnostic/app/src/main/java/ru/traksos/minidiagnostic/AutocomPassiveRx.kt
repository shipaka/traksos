package ru.traksos.minidiagnostic

data class PassiveRxSummary(val bytes: Int, val candidateFrames: Int, val limitReached: Boolean)

// Only counts unsolicited bytes and syntactically plausible ASCII frames.
// Bounded volatile byte preview for an explicitly confirmed isolated bench only.
// No request/reply association, persistent logging or metadata interpretation.
class AutocomPassiveRx {
    companion object { const val MAX_BYTES = 4096; const val PREVIEW_BYTES = 256 }
    private val framer = AutocomReplyFramer()
    private val preview = ByteArray(PREVIEW_BYTES)
    private var previewSize = 0
    private var bytes = 0
    private var frames = 0
    val remaining: Int get() = MAX_BYTES - bytes

    fun accept(chunk: ByteArray, length: Int = chunk.size) {
        require(length in 0..chunk.size)
        val accepted = minOf(length, remaining)
        if (accepted == 0) return
        val copied = minOf(accepted, PREVIEW_BYTES - previewSize)
        chunk.copyInto(preview, previewSize, 0, copied)
        previewSize += copied
        bytes += accepted
        frames += framer.feed(chunk.copyOf(accepted)).size
    }

    fun hexPreview(): String = preview.take(previewSize).joinToString(" ") { (it.toInt() and 255).toString(16).padStart(2, '0').uppercase() }
    fun previewTruncated(): Boolean = bytes > previewSize

    fun summary() = PassiveRxSummary(bytes, frames, remaining == 0)
}
