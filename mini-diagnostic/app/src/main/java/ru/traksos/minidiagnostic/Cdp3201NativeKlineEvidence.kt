package ru.traksos.minidiagnostic

// Static dispatch audit of the supplied stock FW3201 HEX. Not an encoder,
// live port, firmware update or permission to replay any recorded command.
internal object Cdp3201NativeKlineEvidence {
    enum class Family { NATIVE_FIVE_BAUD, FIRMWARE_SWITCH, UNSUPPORTED_SELECTION, UNKNOWN }
    enum class Variant(val opcode: String, val handler: Int, val mode: Int, val readOffsets: List<Int>) {
        V654("654",0x0800F0CE,1,listOf(4,7,13,16)),
        V655("655",0x0800F0DC,0,listOf(4,7,10,13)),
        V65A("65A",0x0800F102,2,listOf(4,7,10,13))
    }
    data class Observation(val variant: Variant, val fieldsByOffset: Map<Int,Int>)

    // The dispatcher ignores arguments for these image switches. Keep the
    // whole family blocked on the normal application, including extra args.
    fun family(recordedCommand: String): Family {
        if (!recordedCommand.startsWith("*") || recordedCommand.length < 4) return Family.UNKNOWN
        return when (recordedCommand.substring(1,4).uppercase(java.util.Locale.ROOT)) {
            "650","651" -> Family.FIRMWARE_SWITCH
            "652","653" -> Family.UNSUPPORTED_SELECTION
            "654","655","65A" -> Family.NATIVE_FIVE_BAUD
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
