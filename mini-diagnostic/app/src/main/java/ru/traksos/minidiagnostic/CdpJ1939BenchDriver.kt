package ru.traksos.minidiagnostic

// Restricted CDP+ driver. The caller must enforce either physical isolation
// or the explicit, independently documented J1939 250k / pin 6/14 pilot route.
// Identity filtering does not establish a physical route.
internal data class CdpJ1939BenchReport(
    val identity: AutocomDriverReport,
    val reference: CdpJ1939ReferenceReport?,
    val transportFailure: String?
)
internal object CdpJ1939BenchDriver {
    private const val MAX_REPLY = 16386
    private const val QUIET_MS = 100L
    fun run(port: AutocomMetadataPort, clock: () -> Long, pause: (Long) -> Unit,
        active: () -> Boolean, activeDm1Only: Boolean = false, route: CdpJ1939Route = CdpJ1939Route.CAN_6_14_250, includeStored: Boolean = false, includeParameters: Boolean = false, stage: (String) -> Unit = {}): CdpJ1939BenchReport {
        require(activeDm1Only || route == CdpJ1939Route.CAN_6_14_250)
        require(!(includeStored || includeParameters) || activeDm1Only)
        val identity = AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
        val model = identity.observations.singleOrNull { it.key == BenchMetaKey.DEVICE }?.value
        val firmware = identity.observations.singleOrNull { it.key == BenchMetaKey.FIRMWARE }?.value
        if(identity.failure != null || identity.traceTruncated || model != "CDP+" ||
            firmware !in setOf("3200","3201"))
            return CdpJ1939BenchReport(identity,null,"IDENTITY_OR_FIRMWARE_UNCONFIRMED")
        var transportFailure: String? = null
        var lastClock = -1L
        fun now(): Long {
            val t = clock()
            check(t >= 0 && t >= lastClock) { "CLOCK" }
            lastClock = t
            return t
        }
        fun fail(reason: String): String? {
            if(transportFailure == null) transportFailure = reason
            return null
        }
        fun usable() = active() && port.connected()
        val reference = CdpJ1939ReferenceSession.run({ frame,timeout ->
            // Once timing/framing/I/O is uncertain, no more writes, even
            // cleanup. Socket closure is not proof of bus teardown.
            if(transportFailure != null) null
            else try {
                if(!usable()) fail("CANCELLED_OR_DISCONNECTED")
                else if(port.available() != 0) fail("UNEXPECTED_INPUT")
                else {
                    val command = frame.toString(Charsets.US_ASCII).removeSuffix("\r")
                    val exact = CdpJ1939Envelope.wire(command,route,includeStored,includeParameters)
                    if(exact == null || !frame.contentEquals(exact)) fail("TX_NOT_ALLOWED")
                    else {
                        stage(command)
                        val start = now()
                        check(usable()) { "CANCELLED" }
                        // The stage callback can take time; recheck the receive boundary before TX.
                        check(port.available() == 0) { "UNEXPECTED_INPUT" }
                        check(usable()) { "CANCELLED" }
                        port.send(frame)
                        val collector = CdpJ1939RawReply()
                        var received = 0
                        var polls = 0
                        var completedAt: Long? = null
                        var result: String? = null
                        while(transportFailure == null) {
                            if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                            val t = now()
                            if(++polls > 1024 || t - start >= timeout) { fail("RESPONSE_TIMEOUT"); break }
                            val available = port.available()
                            if(available < 0) { fail("INVALID_AVAILABLE"); break }
                            if(available > 0) {
                                if(completedAt != null) {
                                    // Unexpected bytes already invalidate this transaction; do not block draining them.
                                    fail("EXTRA_INPUT"); break
                                }
                                val max = minOf(available,256,MAX_REPLY-received)
                                if(max <= 0) { fail("REPLY_LIMIT"); break }
                                val chunk = port.receive(max)
                                if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                                if(now() - start >= timeout) { fail("RESPONSE_TIMEOUT"); break }
                                if(chunk == null || chunk.isEmpty() || chunk.size > max) {
                                    fail("EOF_OR_INVALID_READ"); break
                                }
                                received += chunk.size
                                when(collector.feed(chunk)) {
                                    CdpRawReplyState.INVALID -> { fail("INVALID_FRAME"); break }
                                    CdpRawReplyState.COMPLETE -> completedAt = now()
                                    CdpRawReplyState.WAITING -> Unit
                                }
                            } else {
                                val complete = completedAt
                                if(complete != null && t - complete >= QUIET_MS) {
                                    if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                                    if(now() - start >= timeout) { fail("RESPONSE_TIMEOUT"); break }
                                    result = collector.logical(); break
                                }
                                pause(20L)
                            }
                        }
                        result
                    }
                }
            } catch(_: Exception) { fail("IO_CLOCK_OR_JOURNAL") }
        }, { transportFailure == null && active() },activeDm1Only=activeDm1Only,route=route,includeStored=includeStored,includeParameters=includeParameters)
        return CdpJ1939BenchReport(identity,reference,transportFailure)
    }
}
