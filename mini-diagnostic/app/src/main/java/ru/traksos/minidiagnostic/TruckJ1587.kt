package ru.traksos.minidiagnostic

enum class LegacyIdKind { PID, SID, EXPANDED_UNRESOLVED }
data class LegacyTruckDtc(val identifier: Int, val kind: LegacyIdKind, val fmi: Int?,
    val active: Boolean, val occurrence: Int?, val raw: List<Int>)
sealed interface LegacyTruckCapture {
    data class Table(val mid: Int, val codes: List<LegacyTruckDtc>) : LegacyTruckCapture
    data class Unsupported(val reason: String) : LegacyTruckCapture
    data class Invalid(val reason: String) : LegacyTruckCapture
}
object TruckJ1587 {
    // Input is ONE already delimited J1708 message including its checksum, not a byte stream.
    // Conservative scope: a standalone PID 194 and a normal <=21 byte J1708 frame.
    fun decode(frame: ByteArray): LegacyTruckCapture {
        if (frame.size !in 3..21) return LegacyTruckCapture.Invalid("FRAME_LENGTH")
        val b = frame.map { it.toInt() and 255 }
        if ((b.sum() and 255) != 0) return LegacyTruckCapture.Invalid("CHECKSUM")
        val mid = b[0]
        if (mid < 128) return LegacyTruckCapture.Unsupported("NOT_J1587")
        if (b[1] != 194) return LegacyTruckCapture.Unsupported("NOT_STANDALONE_PID194")
        if (b.size < 4) return LegacyTruckCapture.Invalid("MISSING_COUNT")
        val count = b[2]
        if (count > b.size-4) return LegacyTruckCapture.Invalid("TRUNCATED_TABLE")
        if (count < b.size-4) return LegacyTruckCapture.Unsupported("MULTIPLE_PARAMETERS")
        val end = 3+count
        val codes = mutableListOf<LegacyTruckDtc>()
        var i = 3
        while (i < end) {
            if (end-i < 2) return LegacyTruckCapture.Invalid("TRUNCATED_CODE")
            val start = i
            val identifier = b[i++]
            val flags = b[i++]
            val hasCount = (flags and 0x80) != 0
            if (hasCount && i == end) return LegacyTruckCapture.Invalid("TRUNCATED_OCCURRENCE")
            val occurrence = if (hasCount) b[i++] else null
            val standard = (flags and 0x20) != 0
            val kind = when {
                !standard -> LegacyIdKind.EXPANDED_UNRESOLVED
                (flags and 0x10) != 0 -> LegacyIdKind.SID
                else -> LegacyIdKind.PID
            }
            codes.add(LegacyTruckDtc(identifier,kind,if (standard) flags and 15 else null,
                (flags and 0x40) == 0,occurrence,b.subList(start,i).toList()))
        }
        // A zero-length table is only an observed empty table from this MID, never a
        // vehicle-wide result or proof that all faults have been retrieved.
        return LegacyTruckCapture.Table(mid,codes.toList())
    }
}
