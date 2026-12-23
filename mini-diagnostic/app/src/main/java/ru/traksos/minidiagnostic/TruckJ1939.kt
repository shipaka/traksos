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
        val records = data.subList(2,end).chunked(4).map(J1939DtcRecordBits::decode)
        if (records.singleOrNull()?.kind == J1939DtcRecordBits.Kind.ZERO) {
            // DM1 reports current lamp state. A lit lamp with a zero record
            // is contradictory; DM2 lamps can reflect currently active faults.
            if (kind == TruckDmKind.ACTIVE && J1939DtcRecordBits.hasOnLamp(data[0])) return null
            return TruckDm(kind,sourceAddress,data.take(2),emptyList(),true)
        }
        // Native capture/session readers require a complete list. CDP+ can
        // retain independently decoded records but must report partial evidence.
        if (records.any { it.kind != J1939DtcRecordBits.Kind.MODERN &&
                it.kind != J1939DtcRecordBits.Kind.LEGACY }) return null
        return TruckDm(kind,sourceAddress,data.take(2),records.map { checkNotNull(it.code) },false)
    }
}

// Shared application-record interpretation for native CAN and CDP+ replies.
// A reserved/unavailable code is not an explicit empty DTC record.
internal object J1939DtcRecordBits {
    enum class Kind { ZERO, FILLER, LEGACY, UNAVAILABLE, MODERN }
    data class Record(val kind: Kind, val code: TruckDtc? = null)
    fun decode(b: List<Int>): Record {
        require(b.size == 4 && b.all { it in 0..255 })
        if (b.all { it == 0 }) return Record(Kind.ZERO)
        if (b.all { it == 255 }) return Record(Kind.FILLER)
        val legacy = (b[3] and 128) != 0
        val spn = b[0] or (b[1] shl 8) or ((b[2] and 224) shl 11)
        val occurrence = (b[3] and 127).takeUnless { it == 127 }
        if (legacy) return Record(Kind.LEGACY, TruckDtc(null,b[2] and 31,occurrence,true,b.toList()))
        // Keep the existing CDP+ conservative exclusion of the all-ones SPN.
        if (spn == 0x7FFFF) return Record(Kind.UNAVAILABLE)
        return Record(Kind.MODERN, TruckDtc(spn,b[2] and 31,occurrence,false,b.toList()))
    }
    fun hasOnLamp(status: Int): Boolean = (0..6 step 2).any { ((status shr it) and 3) == 1 }
}
