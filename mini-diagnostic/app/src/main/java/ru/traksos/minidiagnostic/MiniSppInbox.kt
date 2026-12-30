package ru.traksos.minidiagnostic

import java.io.InputStream

/**
 * The foreground service remains the only reader of the physical socket.
 * A screen may consume replies to one explicitly started operation. No TX,
 * retries, periodic queries, or unbounded buffering in this class.
 */
internal class MiniSppInbox {
    private val lock = Any()
    private var stopped = false
    private var unexpected = false
    private var active: Turn? = null
    private val bytes = ByteArray(16384)
    private var offset = 0
    private var size = 0

    fun begin(): Turn? = synchronized(lock) {
        if (stopped || unexpected || active != null || size != 0) null
        else Turn().also { active = it }
    }

    /** false = unsolicited bytes for the passive journal, never a future response. */
    fun receive(src: ByteArray, length: Int): Boolean = synchronized(lock) {
        require(length in 1..src.size)
        check(!stopped)
        val current = active
        if (current == null) {
            unexpected = true
            return@synchronized false
        }
        if (!current.sent || length > bytes.size - size) {
            stopped = true
            error("SPP_UNEXPECTED_OR_OVERSIZED")
        }
        val tail = (offset + size) % bytes.size
        val first = minOf(length, bytes.size - tail)
        src.copyInto(bytes, tail, 0, first)
        src.copyInto(bytes, 0, first, length)
        size += length
        true
    }

    fun stop() = synchronized(lock) {
        stopped = true
        active = null
        bytes.fill(0)
        size = 0
    }

    inner class Turn internal constructor() : InputStream() {
        var sent = false
            private set
        private var closed = false
        private var idle = false
        private var network = false
        private var gmReleased = false
        fun current(): Boolean = synchronized(lock) { !stopped && active === this }
        override fun available(): Int = synchronized(lock) {
            check(current())
            size
        }
        // Diagnostic transports already poll available() with their own deadlines.
        override fun read(dst: ByteArray, off: Int, len: Int): Int = synchronized(lock) {
            check(current())
            require(off >= 0 && len >= 0 && off <= dst.size - len)
            if (len == 0) return@synchronized 0
            check(size > 0)
            val take = minOf(len, size)
            val first = minOf(take, bytes.size - offset)
            bytes.copyInto(dst, off, offset, offset + first)
            bytes.copyInto(dst, off + first, 0, take - first)
            offset = (offset + take) % bytes.size
            size -= take
            take
        }
        override fun read(): Int {
            val one = ByteArray(1)
            read(one, 0, 1)
            return one[0].toInt() and 255
        }
        fun beforeWrite(status: Boolean) = synchronized(lock) {
            check(current() && size == 0)
            sent = true
            if (!status || idle) closed = false
            idle = false
            network = false
            gmReleased = false
        }
        fun response(command: String, reply: String) = synchronized(lock) {
            check(current())
            when (command) {
                "*607" -> closed = reply == "*1"
                "*203" -> {
                    idle = closed && reply.matches(Regex("""\*0 [0-9]{4}"""))
                    if (!idle && !reply.matches(Regex("""\*1 [0-9]{4}"""))) closed = false
                }
                else -> closed = false
            }
        }
        // J1939 has its own typed close acknowledgement on each attempted route.
        fun networkComplete(clean: Boolean) = synchronized(lock) {
            check(current())
            network = clean
        }
        // Only the GM reader can attest an addressed close followed by confirmed idle.
        fun actrosReleased() = synchronized(lock) {
            check(current() && sent && size==0)
            gmReleased = true
        }
        // Only a completed operation may explicitly opt into the no-write case.
        // For cancellation use releaseUnsent(), which fences the old worker
        // atomically before a later call to beforeWrite can reach the socket.
        fun releaseUnsent(): Boolean = synchronized(lock) {
            if (!current() || sent || size != 0) return@synchronized false
            finish(transportOk = true, allowUnsent = true)
        }
        fun finish(transportOk: Boolean, allowUnsent: Boolean = false): Boolean = synchronized(lock) {
            if (!current()) return@synchronized false
            val clean = transportOk && size == 0 &&
                ((!sent && allowUnsent) || (sent && (idle || network || gmReleased)))
            active = null
            stopped = !clean
            bytes.fill(0)
            offset = 0
            size = 0
            clean
        }
    }
}
