package ru.traksos.minidiagnostic

// Offline interpretation only. The observed USB format is not proven for Bluetooth.
enum class MetadataField { DEVICE, SERIAL_CANDIDATE, FIRMWARE_CANDIDATE, SUPPLY }
sealed interface MetadataValue {
    data class Text(val value: String): MetadataValue
    data class Voltage(val centivolts: Int): MetadataValue
}
object AutocomMetadata {
    // The caller must know which request preceded this reply. Never guess from a numeric response.
    fun parse(field: MetadataField, reply: String): MetadataValue? {
        if (reply.length !in 3..65 || !reply.startsWith("*") || !reply.endsWith("\r")) return null
        val body = reply.substring(1, reply.length-1)
        return when (field) {
            MetadataField.DEVICE -> if (body == "CDP+") MetadataValue.Text(body) else null
            MetadataField.SERIAL_CANDIDATE, MetadataField.FIRMWARE_CANDIDATE ->
                if (body.matches(Regex("[0-9]{1,12}"))) MetadataValue.Text(body) else null
            MetadataField.SUPPLY -> {
                if (!body.matches(Regex("0 [0-9]{1,4}"))) return null
                val cv = body.substring(2).toIntOrNull() ?: return null
                if (cv in 0..6000) MetadataValue.Voltage(cv) else null
            }
        }
    }
}
// Bounded CR-delimited stream receiver; reject malformed/oversized input until the next delimiter.
// An incomplete line is never a valid response.
class AutocomReplyFramer {
    private val pending = StringBuilder()
    private var discard = false
    fun feed(bytes: ByteArray): List<String> {
        val lines = mutableListOf<String>()
        for (byte in bytes) {
            val n = byte.toInt() and 255
            if (n == 13) {
                if (!discard && pending.startsWith("*") && pending.length >= 2) lines.add(pending.toString()+"\r")
                pending.clear()
                discard = false
            } else if (!discard) {
                if (n !in 32..126 || pending.length >= 64) {
                    pending.clear()
                    discard = true
                } else pending.append(n.toChar())
            }
        }
        return lines
    }
}
