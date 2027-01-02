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
    // A diagnostic timeout does not imply RFCOMM failure. Only an explicit
    // J1939 retry may borrow this socket and must first synchronize with CDP+.
    private var pendingSync = false
    private val bytes = ByteArray(16384)
    private var offset = 0
    private var size = 0

    // Read-only state for UI and replacement gates; it never grants TX.
    fun awaitingSync(): Boolean = synchronized(lock) { !stopped && pendingSync }

    fun begin(j1939:Boolean=false): Turn? = synchronized(lock) {
        if (stopped || unexpected || active != null || size != 0 || (pendingSync && !j1939)) null
        else Turn(pendingSync).also { active = it }
    }

    /** false = unsolicited bytes for the passive journal, never a future response. */
    fun receive(src: ByteArray, length: Int): Boolean = synchronized(lock) {
        require(length in 1..src.size)
        check(!stopped)
        val current = active
        if (pendingSync && current?.sent != true || current?.parked == true)
            return@synchronized false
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

    private enum class Recovery { STATUS, WAIT_STATUS, CLOSE, WAIT_CLOSE, VERIFY, WAIT_VERIFY, COMPLETE, FAILED }

    inner class Turn internal constructor(val needsSync:Boolean) : InputStream() {
        var parked = false
            private set
        private var recovered = !needsSync
        private var recovery = Recovery.STATUS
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
        fun beforeWrite(status: Boolean, close: Boolean = false) = synchronized(lock) {
            check(current() && size == 0 && !parked)
            // While a timed-out network is parked, *607 must not be confused
            // with an arbitrary non-status write. Each reply unlocks one step.
            if (!recovered) {
                recovery = when {
                    recovery == Recovery.STATUS && status && !close -> Recovery.WAIT_STATUS
                    recovery == Recovery.CLOSE && !status && close -> Recovery.WAIT_CLOSE
                    recovery == Recovery.VERIFY && status && !close -> Recovery.WAIT_VERIFY
                    else -> error("SPP_RECOVERY_REQUIRED")
                }
            }
            sent = true
            if (!status || idle) closed = false
            idle = false
            network = false
            gmReleased = false
        }
        fun response(command: String, reply: String) = synchronized(lock) {
            check(current())
            if (!recovered) {
                val statusOk = command == "*203" && reply.matches(Regex("""\*0 [0-9]{4}"""))
                recovery = when {
                    recovery == Recovery.WAIT_STATUS && statusOk -> Recovery.CLOSE
                    recovery == Recovery.WAIT_CLOSE && command == "*607" && reply == "*1" -> Recovery.VERIFY
                    recovery == Recovery.WAIT_VERIFY && statusOk -> Recovery.COMPLETE
                    else -> Recovery.FAILED
                }
            }
            when (command) {
                "*607" -> closed = reply == "*1"
                "*203" -> {
                    idle = closed && reply.matches(Regex("""\*0 [0-9]{4}"""))
                    if (!idle && !reply.matches(Regex("""\*1 [0-9]{4}"""))) closed = false
                }
                else -> closed = false
            }
        }
        // A late reply cannot be passed into another operation. The service
        // still reads the socket and journals any delayed bytes passively.
        fun parkNetwork() = synchronized(lock) {
            check(current() && (sent || needsSync))
            parked = true
            network = false
            idle = false
            pendingSync = true
        }
        fun synchronizedNetwork() = synchronized(lock) {
            check(current() && needsSync && !parked && size == 0 && idle && recovery == Recovery.COMPLETE)
            pendingSync = false
            recovered = true
        }
        // J1939 has its own typed close acknowledgement on each attempted route.
        fun networkComplete(clean: Boolean) = synchronized(lock) {
            check(current())
            network = clean
        }
        // GM and the prechecked Actros reader attest an addressed close or explicit rejection followed by idle.
        fun actrosReleased() = synchronized(lock) {
            check(current() && sent && size==0)
            gmReleased = true
        }
        // Atomically invalidate an untouched turn before its worker can write.
        // Never reinterpret a quarantined J1939 turn as an ordinary idle link.
        fun releaseUnsent(): Boolean = synchronized(lock) {
            if (!current() || sent || size != 0 || !recovered || pendingSync || parked) return@synchronized false
            finish(transportOk = true, allowUnsent = true)
        }
        fun finish(transportOk: Boolean, allowUnsent: Boolean = false): Boolean = synchronized(lock) {
            if (!current()) return@synchronized false
            val cleanUnsent = allowUnsent && !sent && size == 0 && recovered && !pendingSync && !parked
            val clean = transportOk && (parked || cleanUnsent ||
                (recovered && size == 0 && sent && (idle || network || gmReleased)))
            active = null
            stopped = !clean
            bytes.fill(0)
            offset = 0
            size = 0
            clean
        }
    }
}
