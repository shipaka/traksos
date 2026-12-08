package ru.traksos.minidiagnostic

// ECU-level KWP2000 read-only session, independent of CDP+ wire encoding.
// No guessed addresses, relay settings, firmware commands or Android I/O.
// A future VCI binding must provide a documented per-ECU initialization profile.
internal enum class KwpInitMode { FAST, FIVE_BAUD }
internal data class KwpReadProfile(val tester: Int, val ecu: Int, val init: KwpInitMode,
    val dtcRequest: List<Int>, val expectedKeywords: Pair<Int,Int>, val slowAddress: Int? = null) {
    init {
        require(tester in 0..255 && ecu in 0..255 && tester != ecu)
        require(expectedKeywords.first in 0..255 && expectedKeywords.second in 0..255)
        require(init != KwpInitMode.FIVE_BAUD || (slowAddress != null && slowAddress in 0..255))
        require(dtcRequest.size in 1..16 && dtcRequest.all { it in 0..255 })
        require(dtcRequest.first() in setOf(0x13, 0x17, 0x18))
    }
}
internal object KwpPhysicalFrame {
    fun encode(target: Int, source: Int, payload: List<Int>): ByteArray {
        require(target in 0..255 && source in 0..255 && target != source)
        require(payload.size in 1..255 && payload.all { it in 0..255 })
        val header = if (payload.size <= 63) listOf(0x80 or payload.size, target, source)
            else listOf(0x80, target, source, payload.size)
        val body = header + payload
        return (body + (body.sum() and 255)).map { it.toByte() }.toByteArray()
    }
}
// Evidence from an explicitly associated single ECU bus exchange.
// Full physical fast-init response or complete slow-init byte handshake.
// No timing/voltage guarantee: a real binding must verify those independently.
internal sealed interface KwpInitEvidence {
    data class Fast(val request: ByteArray, val response: ByteArray): KwpInitEvidence
    data class Slow(val address: Int, val sync: Int, val key1: Int, val key2: Int,
        val invertedKeySent: Int, val invertedAddressReceived: Int): KwpInitEvidence
}
internal object KwpInitVerifier {
    fun matches(profile: KwpReadProfile, evidence: KwpInitEvidence?): Boolean =
        when (evidence) {
            is KwpInitEvidence.Fast -> {
                val tx = KwpFrameDecoder.decode(evidence.request) as? KwpFrameResult.Frame
                val rx = KwpFrameDecoder.decode(evidence.response) as? KwpFrameResult.Frame
                profile.init == KwpInitMode.FAST && tx != null && rx != null &&
                    !tx.separateLength && KwpResponseAddress.matches(tx,profile.ecu,profile.tester) &&
                    tx.payload == listOf(0x81) &&
                    KwpResponseAddress.matches(rx,profile.tester,profile.ecu) &&
                    rx.payload == listOf(0xC1,profile.expectedKeywords.first,profile.expectedKeywords.second)
            }
            is KwpInitEvidence.Slow -> profile.init == KwpInitMode.FIVE_BAUD &&
                listOf(evidence.address,evidence.sync,evidence.key1,evidence.key2,
                    evidence.invertedKeySent,evidence.invertedAddressReceived).all { it in 0..255 } &&
                evidence.address == profile.slowAddress && evidence.sync == 0x55 &&
                (evidence.key1 to evidence.key2) == profile.expectedKeywords &&
                evidence.invertedKeySent == (evidence.key2 xor 0xFF) &&
                evidence.invertedAddressReceived == (evidence.address xor 0xFF)
            null -> false
        }
}
internal interface KwpReadPort {
    // Successful init requires positive ECU-level confirmation, not only VCI ACK.
    fun initialize(profile: KwpReadProfile): KwpInitEvidence?
    fun exchange(frame: ByteArray, timeoutMs: Long): ByteArray?
    // Called even after rejected initialization; implementation must distinguish
    // safe local teardown from sending a new frame on an uncertain bus.
    fun close(): Boolean
}
internal enum class KwpReadState { READ_REPLY, ECU_NEGATIVE, PENDING, INIT_FAILED,
    NO_REPLY, INVALID_REPLY, CANCELLED, TRANSPORT_FAILURE }
internal data class KwpReadReport(val state: KwpReadState, val payload: List<Int>,
    val closeConfirmed: Boolean)
internal object KwpReadSession {
    fun run(port: KwpReadPort, profile: KwpReadProfile, active: () -> Boolean = { true }): KwpReadReport {
        if (!active()) return KwpReadReport(KwpReadState.CANCELLED, emptyList(), runCatching { port.close() }.getOrDefault(false))
        var state = KwpReadState.INIT_FAILED
        var payload = emptyList<Int>()
        var closed: Boolean
        try {
            if (KwpInitVerifier.matches(profile,port.initialize(profile))) {
                if (!active()) state = KwpReadState.CANCELLED
                else {
                    val raw = port.exchange(KwpPhysicalFrame.encode(profile.ecu,profile.tester,profile.dtcRequest),5000)
                    val frame = raw?.let { KwpFrameDecoder.decode(it) } as? KwpFrameResult.Frame
                    if (!active()) state = KwpReadState.CANCELLED
                    else if (raw == null) state = KwpReadState.NO_REPLY
                    else if (frame == null || !KwpResponseAddress.matches(frame,profile.tester,profile.ecu))
                        state = KwpReadState.INVALID_REPLY
                    else {
                        val p = frame.payload
                        val sid = profile.dtcRequest.first()
                        state = when {
                            p.size == 3 && p[0] == 0x7F && p[1] == sid ->
                                if (p[2] == 0x78) KwpReadState.PENDING else KwpReadState.ECU_NEGATIVE
                            p.first() == sid + 0x40 && p.size >= 2 -> KwpReadState.READ_REPLY
                            else -> KwpReadState.INVALID_REPLY
                        }
                        if (state in setOf(KwpReadState.READ_REPLY,KwpReadState.ECU_NEGATIVE,KwpReadState.PENDING))
                            payload = p
                    }
                }
            }
        } catch (_: Exception) { state = KwpReadState.TRANSPORT_FAILURE }
        finally { closed = runCatching { port.close() }.getOrDefault(false) }
        // READ_REPLY means matched raw service payload only, not decoded DTCs.
        return KwpReadReport(state,payload,closed)
    }
}
