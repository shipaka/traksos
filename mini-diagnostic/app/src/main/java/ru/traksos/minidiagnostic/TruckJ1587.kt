package ru.traksos.minidiagnostic

enum class LegacyIdKind { PID, SID, EXPANDED_UNRESOLVED }
data class LegacyTruckDtc(val identifier: Int, val kind: LegacyIdKind, val fmi: Int?,
    val active: Boolean, val occurrence: Int?, val raw: List<Int>)
sealed interface LegacyTruckCapture {
    data class Table(val mid: Int, val codes: List<LegacyTruckDtc>) : LegacyTruckCapture
    data class Component(val mid:Int,val subject:Int,val make:String,val model:String) : LegacyTruckCapture
    data class Unsupported(val reason: String) : LegacyTruckCapture
    data class Invalid(val reason: String) : LegacyTruckCapture
}
object TruckJ1587 {
    // Input is ONE already delimited J1708 message including its checksum, not a byte stream.
    // Conservative scope: a standalone PID 194 or 243 and a normal <=21 byte J1708 frame.
    fun decode(frame: ByteArray): LegacyTruckCapture {
        if (frame.size !in 3..21) return LegacyTruckCapture.Invalid("FRAME_LENGTH")
        val b = frame.map { it.toInt() and 255 }
        if ((b.sum() and 255) != 0) return LegacyTruckCapture.Invalid("CHECKSUM")
        val mid = b[0]
        if (mid < 128) return LegacyTruckCapture.Unsupported("NOT_J1587")
        if (b[1] != 194 && b[1] != 243) return LegacyTruckCapture.Unsupported("NOT_STANDALONE_PID194")
        if (b.size < 4) return LegacyTruckCapture.Invalid("MISSING_COUNT")
        val count = b[2]
        if (count > b.size-4) return LegacyTruckCapture.Invalid("TRUNCATED_TABLE")
        if (count < b.size-4) return LegacyTruckCapture.Unsupported("MULTIPLE_PARAMETERS")
        return decodeParameter(mid,b[1],b.subList(3,3+count))
    }

    // One externally associated, ordered PID192 transfer of either supported PID.
    // No timestamps or bus acquisition here; never infer a transfer from a
    // partial stream or create a synthetic J1708 message/checksum.
    fun decodeSections(frames: List<ByteArray>): LegacyTruckCapture =
        joinSections<LegacyTruckCapture>(frames, setOf(194,243),
            { LegacyTruckCapture.Invalid(it) }, { LegacyTruckCapture.Unsupported(it) }, ::decodeParameter)

    // Same validation for the local inspector, including variable-length ID fields.
    internal fun <T> joinSections(
        frames: List<ByteArray>, allowed: Set<Int>,
        invalid: (String) -> T, unsupported: (String) -> T,
        complete: (Int, Int, List<Int>) -> T
    ): T {
        if (frames.size !in 2..16) return invalid("SECTION_COUNT")
        val pid=frames.first().getOrNull(3)?.toInt()?.and(255)
            ?: return invalid("SECTION_LENGTH")
        var mid = -1
        var total = -1
        val data = mutableListOf<Int>()
        val last = frames.size-1
        for ((i,frame) in frames.withIndex()) {
            if (frame.size !in 7..21) return invalid("SECTION_LENGTH")
            val b = frame.map { it.toInt() and 255 }
            if ((b.sum() and 255) != 0) return invalid("CHECKSUM")
            if (b[0] < 128) return unsupported("NOT_J1587")
            if (i == 0) mid = b[0]
            if (mid != b[0]) return invalid("SECTION_MID_MISMATCH")
            if (b[1] != 192 || pid !in allowed)
                return unsupported("NOT_PID192_OF_PID194")
            if (b[3] != pid) return invalid("SECTION_PID_MISMATCH")
            if (b[2] != b.size-4) return invalid("SECTION_BYTE_COUNT")
            if ((b[4] ushr 4) != last || (b[4] and 15) != i)
                return invalid("SECTION_ORDER_OR_TOTAL")
            val start = if (i == 0) 6 else 5
            if (i == 0) {
                total = b[5]
                if (total !in 18..239) return invalid("SECTION_TOTAL_LENGTH")
            }
            val count = b.size-1-start
            if (count !in 1..(if (i == 0) 14 else 15))
                return invalid("SECTION_DATA_LENGTH")
            data.addAll(b.subList(start,b.size-1))
            if (data.size > total || (i != last && data.size >= total))
                return invalid("SECTION_OVERFLOW")
        }
        if (data.size != total) return invalid("SECTION_INCOMPLETE")
        return complete(mid,pid,data)
    }

    // CDP+ 83d021ca: 1df5e, 1e290..1e348 print PID, length and
    // decimal octets. No source MID or checksum survives this conversion.
    // Return only records, never synthesize a source or a wire checksum.
    internal fun cdpRecords(reply:String):List<LegacyTruckDtc>? {
        if(reply.length !in 6..80 || !reply.startsWith("*194 "))return null
        val fields=reply.removeSuffix(" ").substring(5).split(' ')
        val values=fields.map { token ->
            if(token.length !in 1..3 || token.any{it !in '0'..'9'})return null
            token.toInt().takeIf{it<=255} ?: return null
        }
        if(values.first() !in 0..17 || values.size!=values.first()+1)return null
        return records(values.drop(1))
    }

    // Only for the already bounded data field of a checksum-verified message.
    internal fun decodeParameter(mid:Int,pid:Int,b:List<Int>):LegacyTruckCapture {
        if (pid != 194 && pid != 243) return LegacyTruckCapture.Unsupported("OTHER_PID")
        if(pid==243) {
            // The PID header is reconstructed only after checking every
            // frame, sender, section, order and length. No serial retained.
            val payload=ByteArray(b.size+2)
            payload[0]=pid.toByte()
            payload[1]=b.size.toByte()
            b.forEachIndexed { index,value -> payload[index+2]=value.toByte() }
            val c=MiniNetworkIdentity.j1587Component(mid,payload)
                ?: return LegacyTruckCapture.Invalid("INVALID_COMPONENT_ID")
            return LegacyTruckCapture.Component(c.source,c.subject,c.fields[0],c.fields[1])
        }
        var reason="TRUNCATED_CODE"
        val codes=records(b){reason=it} ?: return LegacyTruckCapture.Invalid(reason)
        return LegacyTruckCapture.Table(mid,codes)
    }

    private fun records(b:List<Int>, invalid:(String)->Unit={}):List<LegacyTruckDtc>? {
        val end = b.size
        val codes = mutableListOf<LegacyTruckDtc>()
        var i = 0
        while (i < end) {
            if (end-i < 2) { invalid("TRUNCATED_CODE"); return null }
            val start = i
            val identifier = b[i++]
            val flags = b[i++]
            val hasCount = (flags and 0x80) != 0
            if (hasCount && i == end) { invalid("TRUNCATED_OCCURRENCE"); return null }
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
        return codes.toList()
    }
}
