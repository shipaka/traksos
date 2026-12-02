package ru.traksos.minidiagnostic

enum class ExchangeState { IDLE, WAITING, COMPLETE, FAILED }
enum class ExchangeFailure { CLOCK, TIMEOUT, OVERLAP, UNSOLICITED, MALFORMED, EXTRA_DATA, CANCELLED, UNEXPECTED_REPLY }
data class ExchangeSnapshot(val state: ExchangeState, val observation: BenchMetaObservation?, val failure: ExchangeFailure?)

// Single-transaction state machine for offline/synthetic tests of observed VCI metadata.
// A fresh instance is required for each transaction. This class has no I/O, no command
// generation, no automatic retry, and no authority to send any byte to the adapter.
class AutocomMetadataExchange(private val timeoutMs: Long = 1500L) {
    init { require(timeoutMs in 1L..10000L) }
    private var state = ExchangeState.IDLE
    private var observation: BenchMetaObservation? = null
    private var failure: ExchangeFailure? = null
    private var key: BenchMetaKey? = null
    private var started = 0L
    private var lastTime = 0L
    private val pending = StringBuilder()
    fun snapshot() = ExchangeSnapshot(state, observation, failure)

    private fun fail(reason: ExchangeFailure): ExchangeSnapshot {
        if (state != ExchangeState.FAILED) {
            state = ExchangeState.FAILED
            failure = reason
            observation = null
            pending.clear()
        }
        return snapshot()
    }
    private fun clock(now: Long): Boolean {
        if (now < 0 || now < lastTime) { fail(ExchangeFailure.CLOCK); return false }
        lastTime = now
        if (state == ExchangeState.WAITING && now - started >= timeoutMs) {
            fail(ExchangeFailure.TIMEOUT); return false
        }
        return true
    }
    // Records an already-observed request; does not transmit it.
    fun begin(expected: BenchMetaKey, nowMs: Long): ExchangeSnapshot {
        if (state == ExchangeState.FAILED) return snapshot()
        if (!clock(nowMs)) return snapshot()
        if (state != ExchangeState.IDLE) return fail(ExchangeFailure.OVERLAP)
        key = expected
        started = nowMs
        state = ExchangeState.WAITING
        return snapshot()
    }
    fun feed(bytes: ByteArray, nowMs: Long): ExchangeSnapshot {
        if (state == ExchangeState.FAILED || !clock(nowMs)) return snapshot()
        if (bytes.isEmpty()) return snapshot()
        if (state == ExchangeState.COMPLETE) return fail(ExchangeFailure.EXTRA_DATA)
        if (state != ExchangeState.WAITING) return fail(ExchangeFailure.UNSOLICITED)
        for ((index, byte) in bytes.withIndex()) {
            val value = byte.toInt() and 255
            if (value == 13) {
                if (index != bytes.lastIndex) return fail(ExchangeFailure.EXTRA_DATA)
                val result = AutocomBenchCapture.parseObservation(key!!, pending.toString())
                    ?: return fail(ExchangeFailure.UNEXPECTED_REPLY)
                pending.clear()
                observation = result
                state = ExchangeState.COMPLETE
            } else {
                if (value !in 32..126 || pending.length >= 64 ||
                    (pending.isEmpty() && value != 42)) return fail(ExchangeFailure.MALFORMED)
                pending.append(value.toChar())
            }
        }
        return snapshot()
    }
    fun tick(nowMs: Long): ExchangeSnapshot {
        if (state != ExchangeState.FAILED) clock(nowMs)
        return snapshot()
    }
    fun cancel(): ExchangeSnapshot = if (state == ExchangeState.COMPLETE) snapshot()
        else fail(ExchangeFailure.CANCELLED)
}
