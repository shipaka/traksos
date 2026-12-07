package ru.traksos.minidiagnostic

// Static dispatch audit of the supplied stock FW3201 HEX. Not an encoder,
// live port, firmware update or permission to replay any recorded command.
internal object Cdp3201NativeKlineEvidence {
    enum class Family { NATIVE_FIVE_BAUD, FIRMWARE_SWITCH, UNSUPPORTED_SELECTION, UNKNOWN }
    enum class Variant(val opcode: String, val handler: Int, val mode: Int, val readOffsets: List<Int>) {
        V656("656",0x0800F0CE,1,listOf(4,7,10,13,16)),
        V657("657",0x0800F0DC,0,listOf(4,7,10,13)),
        V65A("65A",0x0800F102,2,listOf(4,7,10,13))
    }
    data class Observation(val variant: Variant, val fieldsByOffset: Map<Int,Int>) {
        // The two nibbles at positions 4/5 go separately to the selector.
        val selectorPair: Pair<Int,Int> get() = fieldsByOffset.getValue(4).let { (it shr 4) to (it and 15) }
        // Values passed to the firmware's 5-baud bit sender, in order.
        val slowInitBytes: List<Int> get() = (if (variant == Variant.V656) listOf(7,10) else listOf(7))
            .map { fieldsByOffset.getValue(it) }
        val followupByte: Int get() = fieldsByOffset.getValue(if (variant == Variant.V656) 13 else 10)
        val followupDelayArgument: Int get() = fieldsByOffset.getValue(if (variant == Variant.V656) 16 else 13)
    }
    enum class ReplyState { INIT_NO_ANSWER, KEYWORD_TIMEOUT, KEEPALIVE_ERROR, NUMERIC_OBSERVATION, UNKNOWN, ABSENT }
    data class Reply(val state: ReplyState, val decimalValue: Int? = null)
    // Exact CR-delimited single reply. Decimal observation is not proof of
    // ECU identity, complete initialization or successful DTC read.
    fun inspectReply(raw: String?): Reply {
        if (raw == null) return Reply(ReplyState.ABSENT)
        return when (raw) {
            "*No answer to 5baud init!\r" -> Reply(ReplyState.INIT_NO_ANSWER)
            "*KW1 & KW2 timeout\r" -> Reply(ReplyState.KEYWORD_TIMEOUT)
            "*Keep alive message error\r" -> Reply(ReplyState.KEEPALIVE_ERROR)
            else -> {
                val n = if (raw.matches(Regex("\\*[0-9]{1,5}\\r"))) raw.substring(1,raw.length-1).toIntOrNull() else null
                if (n != null && n in 0..65535) Reply(ReplyState.NUMERIC_OBSERVATION,n)
                else Reply(ReplyState.UNKNOWN)
            }
        }
    }

    // The dispatcher ignores arguments for these image switches. Keep the
    // whole family blocked on the normal application, including extra args.
    fun family(recordedCommand: String): Family {
        if (!recordedCommand.startsWith("*") || recordedCommand.length < 4) return Family.UNKNOWN
        return when (recordedCommand.substring(1,4).uppercase(java.util.Locale.ROOT)) {
            "650","651" -> Family.FIRMWARE_SWITCH
            "652","653" -> Family.UNSUPPORTED_SELECTION
            "656","657","65A" -> Family.NATIVE_FIVE_BAUD
            else -> Family.UNKNOWN
        }
    }

    // Interpret only offsets proven to be read as two hex digits in the
    // firmware. Buffer positions exclude '*'. This is NOT a complete syntax
    // validator: delimiters, other fields and ECU semantics are unverified.
    fun inspect(recordedCommand: String): Observation? {
        if (recordedCommand.length > 128 || family(recordedCommand) != Family.NATIVE_FIVE_BAUD)
            return null
        val body = recordedCommand.removePrefix("*").removeSuffix("\r")
        if (body.any { it.code !in 32..126 }) return null
        val variant = Variant.entries.singleOrNull { it.opcode.equals(body.take(3),ignoreCase=true) }
            ?: return null
        val values = linkedMapOf<Int,Int>()
        for (offset in variant.readOffsets) {
            val field = body.substring(offset.coerceAtMost(body.length), (offset+2).coerceAtMost(body.length))
            if (!field.matches(Regex("[0-9A-Fa-f]{2}"))) return null
            values[offset] = field.toInt(16)
        }
        return Observation(variant,values)
    }
}
