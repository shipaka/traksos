package ru.traksos.minidiagnostic

enum class TruckDmKind(val pgn: Int) { ACTIVE(65226), PREVIOUS(65227) }
data class TruckDtc(val spn: Int?, val fmi: Int, val occurrence: Int?, val legacyConversion: Boolean, val raw: List<Int>)
data class TruckDm(val kind: TruckDmKind, val sourceAddress: Int, val lampBytes: List<Int>, val codes: List<TruckDtc>, val explicitNoCodes: Boolean)
object TruckJ1939 {
    // Decodes complete DM payloads only, not TP fragments or arbitrary CAN traffic.
    // Input must be from a validated capture, with source address and PGN retained.
    fun decode(pgn: Int, sourceAddress: Int, payload: ByteArray): TruckDm? {
        val kind = TruckDmKind.entries.firstOrNull { it.pgn == pgn } ?: return null
        if (sourceAddress !in 0..253 || payload.size !in 6..1785) return null
        val data = payload.map { it.toInt() and 255 }
        val countBytes = data.size - 2
        // Single CAN frame may include two FF padding bytes. Reassembled payload must be exact.
        val end = if (data.size == 8 && data.takeLast(2).all { it == 255 }) 6 else data.size
        if ((end - 2) % 4 != 0 || countBytes < 4) return null
        val chunks = data.subList(2,end).chunked(4)
        if (chunks.size == 1 && chunks[0].all { it == 0 })
            return TruckDm(kind,sourceAddress,data.take(2),emptyList(),true)
        // Reject ambiguous sentinels instead of reporting a clean bill of health.
        if (chunks.any { it.all { v -> v == 0 } || it.all { v -> v == 255 } }) return null
        val codes = chunks.map { b ->
            val legacy = (b[3] and 128) != 0
            val spn = if (legacy) null else b[0] or (b[1] shl 8) or ((b[2] and 224) shl 11)
            val count = b[3] and 127
            TruckDtc(spn,b[2] and 31,if (count == 127) null else count,legacy,b.toList())
        }
        return TruckDm(kind,sourceAddress,data.take(2),codes,false)
    }
}
