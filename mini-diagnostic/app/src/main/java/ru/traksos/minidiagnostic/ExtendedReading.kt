package ru.traksos.minidiagnostic

import java.io.File

internal object ExtendedReading {
    private val known = MiniJ1939Parameters.signals.map { it.pgn to it.spn }.toSet()
    fun cached(dir:File):ArchiveSignals? = try {
        val file=File(dir,"signals-1384.csv")
        if(file.length() in 134814L..136628L) ArchiveSignals.load(file.readBytes()) else null
    } catch(_:Exception){ null }

    fun rows(fields:List<ArchiveSignals.Field>,pgn:Int,data:ByteArray):List<String>{
        if(data.size!=8)return emptyList()
        return fields.mapNotNull { f ->
            if(f.pgn!=pgn || (pgn to f.spn) in known) null
            else f.value(data)?.let { f.label+" · "+it+" (расчёт по справочнику)" }
        }
    }
}
