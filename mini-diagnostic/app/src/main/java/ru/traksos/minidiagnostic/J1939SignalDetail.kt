package ru.traksos.minidiagnostic

internal object J1939SignalDetail {
    private val fields = MiniJ1939Parameters.signals.groupBy { it.pgn to it.channel }
    fun describe(pgn: Int, id: String): String {
        val f = fields[pgn to id]?.singleOrNull() ?: return "Нет однозначной формулы для этой группы"
        return buildString {
            append("SPN ${f.spn} · ")
            if (f.length == 1) append("байт ${f.offset+1}")
            else append("байты ${f.offset+1}–${f.offset+f.length}, младший первым")
            if (f.bitShift != 0 || f.bitMask < ((1L shl (8*f.length))-1)) {
                append(" · сдвиг вправо ${f.bitShift}, маска 0x${f.bitMask.toString(16).uppercase()}")
            }
            append("\nКод × ${f.scale}")
            if (f.bias < 0) append(" − ${-f.bias}")
            if (f.bias > 0) append(" + ${f.bias}")
            append(" · код 0…${f.maxRaw}")
            if (f.noxReady) append(" · нужна готовность датчика NOx")
        }
    }
}
