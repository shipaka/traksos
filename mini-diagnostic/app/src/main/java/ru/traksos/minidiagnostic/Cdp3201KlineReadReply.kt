package ru.traksos.minidiagnostic

// Stock 3201 native K-Line loop: mode H emits two hex digits per received
// value, a trailing space per value, then CR. Decimal mode emits 16-bit
// values. An FF value can also represent a firmware timeout placeholder;
// never turn a token stream directly into a verified ECU response.
internal enum class CdpKlineValueFormat { HEX_BYTE, DECIMAL_WORD }
internal sealed interface CdpKlineReadReply {
    data class Values(val values: List<Int>, val possiblyContainsTimeout: Boolean): CdpKlineReadReply
    object Invalid: CdpKlineReadReply
    object Missing: CdpKlineReadReply
}
internal object Cdp3201KlineReadReply {
    fun parse(raw: String?, format: CdpKlineValueFormat): CdpKlineReadReply {
        if (raw == null) return CdpKlineReadReply.Missing
        if (raw.length !in 4..2048 || !raw.startsWith("*") || !raw.endsWith(" \r"))
            return CdpKlineReadReply.Invalid
        val tokens = raw.substring(1,raw.length-2).split(' ')
        if (tokens.size !in 1..260) return CdpKlineReadReply.Invalid
        val regex = if(format == CdpKlineValueFormat.HEX_BYTE) Regex("[0-9A-Fa-f]{2}") else Regex("[0-9]{1,5}")
        val radix = if(format == CdpKlineValueFormat.HEX_BYTE) 16 else 10
        val maximum = if(format == CdpKlineValueFormat.HEX_BYTE) 255 else 65535
        val values = mutableListOf<Int>()
        for(token in tokens) {
            if(!regex.matches(token)) return CdpKlineReadReply.Invalid
            val v=token.toIntOrNull(radix) ?: return CdpKlineReadReply.Invalid
            if(v !in 0..maximum) return CdpKlineReadReply.Invalid
            values.add(v)
        }
        return CdpKlineReadReply.Values(values.toList(),255 in values)
    }
}
