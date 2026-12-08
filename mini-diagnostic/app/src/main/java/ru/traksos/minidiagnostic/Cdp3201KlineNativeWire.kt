package ru.traksos.minidiagnostic

// Static stock 3201 wire candidates. No Bluetooth send, no approved target,
// no guarantee that this byte-at-a-time exchange implements ISO14230 framing.
// Firmware dispatcher 0x08000520, nested 5/0/7 and 5/0/8 branches.
internal object Cdp3201KlineNativeWire {
    const val CLOSE_NO_FINAL_BYTE = "*507\r"
    enum class CloseReply { ADAPTER_ACK, ADAPTER_NEGATIVE, ABSENT, UNKNOWN }
    fun closeReply(raw: String?): CloseReply = when(raw) {
        "*1\r" -> CloseReply.ADAPTER_ACK
        "*!\r" -> CloseReply.ADAPTER_NEGATIVE
        null -> CloseReply.ABSENT
        else -> CloseReply.UNKNOWN
    }

    // Only the exact physical DTC read frame already specified by a profile.
    // 508H reads hex digits at offsets 4+3*n and 5+3*n, stopping at NUL
    // after a pair. The separator is ignored by this firmware loop; choose
    // ASCII space and no trailing separator. This is a static candidate only.
    fun readCandidate(profile: KwpReadProfile, frame: ByteArray): String? {
        val expected = KwpPhysicalFrame.encode(profile.ecu,profile.tester,profile.dtcRequest)
        if (!frame.contentEquals(expected) || frame.size !in 5..20) return null
        val decoded=KwpFrameDecoder.decode(frame) as? KwpFrameResult.Frame ?: return null
        if (!KwpResponseAddress.matches(decoded,profile.ecu,profile.tester) ||
            decoded.payload != profile.dtcRequest || decoded.payload.first() !in setOf(0x13,0x17,0x18)) return null
        return frame.joinToString(" ",prefix="*508H",postfix="\r") {
            "%02X".format(java.util.Locale.ROOT,it.toInt() and 255)
        }
    }

    // Never use ACK to assert a physical relay is disconnected. No optional
    // final byte permitted; stock 507 handler otherwise transmits that byte.
    fun isPlainClose(recorded: String): Boolean = recorded == CLOSE_NO_FINAL_BYTE
}
