package ru.traksos.minidiagnostic

// Independent, transport-neutral CDP+ metadata driver. Full metadata: isolated VCI only.
// Narrow identity probe: only model and firmware, before any vehicle session.
// No arbitrary TX, ECU requests, pin switching, reset or automatic retries.
internal interface AutocomMetadataPort {
    fun connected(): Boolean
    fun available(): Int
    fun send(bytes: ByteArray)
    fun receive(maxBytes: Int): ByteArray?
}

internal data class AutocomDriverFrame(val timeMs: Long, val tx: Boolean, val bytes: ByteArray)
internal data class AutocomDriverReport(
    val observations: List<BenchMetaObservation>,
    val frames: List<AutocomDriverFrame>,
    val failure: String?,
    val traceTruncated: Boolean
)

internal object AutocomMetadataDriver {
    const val TIMEOUT_MS = 2200L
    private val fullSequence = listOf(BenchMetaKey.DEVICE, BenchMetaKey.SERIAL,
        BenchMetaKey.FIRMWARE, BenchMetaKey.VOLTAGE)

    private val identitySequence = listOf(BenchMetaKey.DEVICE, BenchMetaKey.FIRMWARE)

    fun run(port: AutocomMetadataPort, clock: () -> Long, pause: (Long) -> Unit,
        active: () -> Boolean, identityOnly: Boolean = false, progress: (AutocomDriverReport) -> Unit = {}): AutocomDriverReport {
        val observations = mutableListOf<BenchMetaObservation>()
        val frames = mutableListOf<AutocomDriverFrame>()
        var truncated = false
        var lastClock = -1L
        fun now(): Long {
            val t = clock()
            check(t >= 0 && t >= lastClock) { "CLOCK" }
            lastClock = t
            return t
        }
        fun report(failure: String? = null) =
            AutocomDriverReport(observations.toList(), frames.toList(), failure, truncated)
        fun record(t: Long, tx: Boolean, bytes: ByteArray) {
            if (frames.size < 128) frames.add(AutocomDriverFrame(t, tx, bytes.copyOf()))
            else truncated = true
            progress(report())
        }
        fun usable() = active() && port.connected()
        return try {
            for (key in if (identityOnly) identitySequence else fullSequence) {
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                val pending = port.available()
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                if (pending < 0) return report("INVALID_AVAILABLE")
                if (pending != 0) return report("UNEXPECTED_INPUT")
                val exchange = AutocomMetadataExchange(TIMEOUT_MS)
                val request = (key.command + "\r").toByteArray(Charsets.US_ASCII)
                val sentAt = now()
                exchange.begin(key, sentAt)
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                try { port.send(request) }
                catch (_: Exception) { return report("TX_FAILED_OR_UNCONFIRMED") }
                record(sentAt, true, request)
                var received = 0
                var polls = 0
                while (exchange.snapshot().state == ExchangeState.WAITING) {
                    if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                    if (++polls > 512) return report("POLL_LIMIT")
                    if (exchange.tick(now()).state != ExchangeState.WAITING) break
                    val count = port.available()
                    if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                    if (exchange.tick(now()).state != ExchangeState.WAITING) break
                    if (count < 0) return report("INVALID_AVAILABLE")
                    if (count == 0) { pause(20); continue }
                    val max = minOf(count, 65 - received)
                    if (max <= 0) return report("REPLY_LIMIT")
                    val chunk = try { port.receive(max) }
                        catch (_: Exception) { return report("RX_IO") }
                        ?: return report("EOF")
                    if (chunk.isEmpty() || chunk.size > max) return report("INVALID_READ_SIZE")
                    received += chunk.size
                    val at = now()
                    record(at, false, chunk)
                    if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                    exchange.feed(chunk, at)
                    if (received >= 65 && exchange.snapshot().state == ExchangeState.WAITING)
                        return report("REPLY_LIMIT")
                }
                val snap = exchange.snapshot()
                val observation = snap.observation
                if (snap.state != ExchangeState.COMPLETE || observation == null)
                    return report(snap.failure?.name ?: "INCOMPLETE")
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                pause(100)
                now()
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                val extra = port.available()
                if (!usable()) return report("DISCONNECTED_OR_CANCELLED")
                if (extra < 0) return report("INVALID_AVAILABLE")
                if (extra != 0) return report("EXTRA_DATA")
                observations.add(observation)
                progress(report())
            }
            report()
        } catch (_: Exception) {
            report("IO_OR_CLOCK")
        }
    }
}
