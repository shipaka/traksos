package ru.traksos.minidiagnostic

// Experimental contextual response shape: source byte followed by exactly eight
// payload bytes. Requested PGN is context, NOT an independently received CAN ID.
internal enum class CdpJ1939ParameterRead(val pgn: Int, val title: String) {
    EEC1(61444,"Обороты и крутящий момент"),
    ET1(65262,"Температуры двигателя"),
    EFL_P1(65263,"Давление и уровень масла");
    val command: String get() = "*608V" + listOf(pgn shr 16,(pgn shr 8) and 255,pgn and 255)
        .joinToString("_"){it.toString(16).uppercase().padStart(2,'0')}
}
internal sealed interface CdpJ1939ParameterReply {
    data class Data(val readings: List<MiniJ1939Observation>, val unassociatedSources: List<Int>,
        val noDataSegments: Int): CdpJ1939ParameterReply
    object NoData: CdpJ1939ParameterReply
    object Invalid: CdpJ1939ParameterReply
    object AdapterError: CdpJ1939ParameterReply
}
internal object CdpJ1939ParameterParser {
    private val byte = Regex("[0-9A-Fa-f]{2}")
    fun parse(read: CdpJ1939ParameterRead, reply: String, dm1Sources: Set<Int>): CdpJ1939ParameterReply =
        parsePgn(read.pgn,reply,dm1Sources)

    // Restricted additional PGNs were already allowed by ExtraSnapshot.FUEL and INTAKE.
    fun parsePaired(pgn:Int,reply:String,dm1Sources:Set<Int>):CdpJ1939ParameterReply {
        if(pgn !in ExtraSnapshot.FUEL_AIR_SERIES.keys) return CdpJ1939ParameterReply.Invalid
        return parsePgn(pgn,reply,dm1Sources)
    }
    private fun parsePgn(pgn:Int,reply:String,dm1Sources:Set<Int>):CdpJ1939ParameterReply {
        if(reply.length !in 1..16384 || reply.any{it.code !in 32..126}) return CdpJ1939ParameterReply.Invalid
        if(dm1Sources.isEmpty() || dm1Sources.any{it !in 0..253}) return CdpJ1939ParameterReply.Invalid
        val text=reply.trim()
        if(text=="FF" || text.startsWith("!")) return CdpJ1939ParameterReply.AdapterError
        val parts=text.split('&')
        if(parts.size>64) return CdpJ1939ParameterReply.Invalid
        val seen=mutableSetOf<Int>()
        val readings=mutableListOf<MiniJ1939Observation>()
        val other=mutableListOf<Int>()
        var missing=0
        for(part in parts) {
            val p=part.trim()
            if(p=="#") { missing++; continue }
            val fields=p.removeSuffix("#").trimEnd().split(Regex(" +"))
            if(fields.size!=9 || fields.any{!byte.matches(it)}) return CdpJ1939ParameterReply.Invalid
            val v=fields.map{it.toInt(16)}
            val source=v.first()
            if(source !in 0..253 || !seen.add(source)) return CdpJ1939ParameterReply.Invalid
            if(source !in dm1Sources) { other.add(source); continue }
            // Reconstruct context for the existing decoder; no observed priority
            // or CAN identifier is asserted. Source association is not ECU identity.
            val id=(pgn shl 8) or source
            val observation=MiniJ1939Parameters.decode(id,true,v.drop(1).map{it.toByte()}.toByteArray(),source)
                ?: return CdpJ1939ParameterReply.Invalid
            readings.add(observation)
        }
        return if(seen.isEmpty()) CdpJ1939ParameterReply.NoData
            else CdpJ1939ParameterReply.Data(readings.toList(),other.toList(),missing)
    }
}
