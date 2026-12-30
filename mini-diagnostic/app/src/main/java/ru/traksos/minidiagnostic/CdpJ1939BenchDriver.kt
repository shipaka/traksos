package ru.traksos.minidiagnostic

// Restricted CDP+ driver. The caller must enforce either physical isolation
// or the explicit, independently documented J1939 250k / pin 6/14 pilot route.
// Identity filtering does not establish a physical route.
internal data class CdpJ1939BenchReport(
    val identity: AutocomDriverReport,
    val reference: CdpJ1939ReferenceReport?,
    val transportFailure: String?,
    val initReplyMs: Long? = null,
    val dm1ReplyMs: Long? = null
)
internal object CdpJ1939BenchDriver {
    private const val MAX_REPLY = 16386
    private const val QUIET_MS = 100L
    fun run(port: AutocomMetadataPort, clock: () -> Long, pause: (Long) -> Unit,
        active: () -> Boolean, activeDm1Only: Boolean = false, route: CdpJ1939Channel = CdpJ1939Route.CAN_6_14_250, includeStored: Boolean = false, includeParameters: Boolean = false,
        seriesRead: CdpJ1939ParameterRead? = null,
        roomForSample: () -> Boolean = { true },
        onParameter: (CdpJ1939ParameterRead, CdpJ1939ParameterReply) -> Unit = { _, _ -> },
        extra:ExtraSnapshot?=null, groupOnly:Boolean=false,
        onDtc: (CdpEmissionRead, CdpJ1939Reply) -> Unit = { _, _ -> },
        onExtraParameter: (Int, List<MiniJ1939Observation>) -> Unit = { _, _ -> },
        onPairedSample:(J1939PairedSample)->Boolean={false},
        eobd:Boolean = false,
        stage: (String) -> Unit = {}): CdpJ1939BenchReport {
        require(activeDm1Only || route == CdpJ1939Route.CAN_6_14_250)
        require(route !is CdpIsolatedDm1 || (activeDm1Only && !includeStored && !includeParameters &&
            seriesRead == null && extra == null && !groupOnly))
        require(!(includeStored || includeParameters) || activeDm1Only)
        require(seriesRead == null || (activeDm1Only && includeParameters))
        require(!groupOnly || (extra?.shortProfile==false && includeParameters && seriesRead==null))
        require(!eobd || (route == CdpJ1939Route.CAN_6_14_250 && activeDm1Only &&
            !includeStored && !includeParameters && seriesRead == null && extra == null && !groupOnly))
        val identity = AutocomMetadataDriver.run(port,clock,pause,active,identityOnly=true)
        if (PhoneAdapterCheck.from(identity) != PhoneAdapterCheck.MATCH)
            return CdpJ1939BenchReport(identity,null,"IDENTITY_OR_FIRMWARE_UNCONFIRMED")
        var transportFailure: String? = null
        var initReplyMs: Long? = null
        var dm1ReplyMs: Long? = null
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
        val exchangePort = CdpJ1939ReferencePort exchange@{ frame,timeout ->
            // Once timing/framing/I/O is uncertain, no more writes, even
            // cleanup. Socket closure is not proof of bus teardown.
            if(transportFailure != null) null
            else try {
                if(!usable()) return@exchange fail("CANCELLED_OR_DISCONNECTED")
                val pending=port.available()
                if(!usable()) return@exchange fail("CANCELLED_OR_DISCONNECTED")
                if(pending<0) fail("INVALID_AVAILABLE")
                else if(pending!=0) fail("UNEXPECTED_INPUT")
                else {
                    val command = frame.toString(Charsets.US_ASCII).removeSuffix("\r")
                    val exact = if(eobd) CdpJ1939Eobd.wire(command) else CdpJ1939Envelope.wire(command,route,includeStored,includeParameters,extra,groupOnly)
                    if(exact == null || !frame.contentEquals(exact)) fail("TX_NOT_ALLOWED")
                    else {
                        stage(command)
                        val start = now()
                        if(!usable()) return@exchange fail("CANCELLED_OR_DISCONNECTED")
                        port.send(frame)
                        val collector = CdpJ1939RawReply()
                        var received = 0
                        var idlePolls = 0
                        var completedAt: Long? = null
                        var result: String? = null
                        while(transportFailure == null) {
                            if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                            val t = now()
                            // Received bytes are bounded by MAX_REPLY. Count only idle
                            // polls for the frozen-clock fallback, independent of SPP chunking.
                            // The deadline applies through CR. The silence check can finish
                            // afterwards but must never extend the window for another byte.
                            if(completedAt == null && t - start >= timeout) {
                                fail("RESPONSE_TIMEOUT"); break
                            }
                            val available = port.available()
                            if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                            val checkedAt=now()
                            if(completedAt==null && checkedAt-start>=timeout) {
                                fail("RESPONSE_TIMEOUT"); break
                            }
                            if(available < 0) { fail("INVALID_AVAILABLE"); break }
                            if(available > 0) {
                                if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                                if(completedAt != null) {
                                    val extra = minOf(available,256,MAX_REPLY-received)
                                    if(extra>0) port.receive(extra)
                                    fail("EXTRA_INPUT"); break
                                }
                                val max = minOf(available,256,MAX_REPLY-received)
                                if(max <= 0) { fail("REPLY_LIMIT"); break }
                                val chunk = port.receive(max)
                                if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                                val receivedAt=now()
                                if(receivedAt-start>=timeout) { fail("RESPONSE_TIMEOUT"); break }
                                if(chunk == null || chunk.isEmpty() || chunk.size > max) {
                                    fail("EOF_OR_INVALID_READ"); break
                                }
                                received += chunk.size
                                when(collector.feed(chunk)) {
                                    CdpRawReplyState.INVALID -> { fail("INVALID_FRAME"); break }
                                    CdpRawReplyState.COMPLETE -> {
                                        completedAt = receivedAt
                                    }
                                    CdpRawReplyState.WAITING -> Unit
                                }
                            } else {
                                val complete = completedAt
                                if(complete != null && checkedAt - complete >= QUIET_MS) {
                                    if(!usable()) { fail("CANCELLED_OR_DISCONNECTED"); break }
                                    // Measure through the CR, excluding the quiet guard. Never
                                    // publish timing for a reply rejected by the guard.
                                    val logical = checkNotNull(collector.logical())
                                    // Preserve the reset/init handshake byte-for-byte. An invalid
                                    // data reply follows the existing invalid-read/close path.
                                    result = CdpJ1939WireNumbers.forCommand(command,logical)
                                    when (command) {
                                        route.initCommand, CdpJ1939Eobd.SEARCH -> initReplyMs = complete - start
                                        CdpJ1939Envelope.request(CdpEmissionRead.DM1) -> dm1ReplyMs = complete - start
                                    }
                                    break
                                }
                                if(++idlePolls > 1024) { fail("RESPONSE_TIMEOUT"); break }
                                pause(20L)
                            }
                        }
                        result
                    }
                }
            } catch(_: Exception) { fail("IO_CLOCK_OR_JOURNAL") }
        }
        val ready = { transportFailure == null && active() }
        val reference = if(eobd) CdpJ1939Eobd.run(exchangePort,ready,onDtc)
            else CdpJ1939ReferenceSession.run(exchangePort,ready,activeDm1Only=activeDm1Only,route=route,includeStored=includeStored,includeParameters=includeParameters,onParameter=onParameter,extra=extra,groupOnly=groupOnly,onDtc=onDtc,
            seriesRead=seriesRead, roomForFullRead=roomForSample, onExtraParameter=onExtraParameter,onPairedSample=onPairedSample, nextSample={
                // Keep cancellation responsive during the inter-sample pause.
                var remaining = 20
                while (remaining > 0 && usable()) {
                    pause(50L)
                    remaining--
                }
                usable() && roomForSample()
            })
        return CdpJ1939BenchReport(identity,reference,transportFailure,initReplyMs,dm1ReplyMs)
    }
}
