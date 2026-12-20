package ru.traksos.minidiagnostic

import java.math.BigDecimal
import java.util.Locale

// Linux candump -L / log-file format only. One bus, classic CAN data frames.
// No SocketCAN access, transmission, Autocom wire-format inference or replay.
object TruckCandumpImport {
    data class Result(val normalized: String?, val skippedStandard: Int, val issue: String?)
    private val row = Regex("""^\(([0-9]{1,12}(?:\.[0-9]{1,9})?)\)\s+([A-Za-z0-9_.:-]{1,32})\s+([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})#([0-9A-Fa-f]{2,16})$""")
    fun normalize(input: String): Result = parse(input,false)
    internal fun allFrames(input:String):Result = parse(input,true)
    private fun parse(input:String,keepStandard:Boolean):Result {
        fun fail(reason: String) = Result(null, 0, reason)
        if (input.length > TruckOfflineReview.MAX_INPUT) return fail("Слишком длинная запись candump")
        val lines = input.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        if (lines.size !in 1..512) return fail("Нужно от 1 до 512 кадров candump")
        var first: BigDecimal? = null
        var last: BigDecimal? = null
        var bus: String? = null
        var skipped = 0
        val normalized = mutableListOf<String>()
        for ((i, line) in lines.withIndex()) {
            val invalid = "Некорректный кадр candump: строка " + (i + 1)
            val m = row.matchEntire(line) ?: return fail(invalid)
            val (time, iface, id, data) = m.destructured
            if (data.length % 2 != 0) return fail(invalid)
            val now = time.toBigDecimal()
            if (last?.let { now < it } == true) return fail("Нарушен порядок времени candump")
            if (bus != null && bus != iface) return fail("Нельзя смешивать разные шины CAN")
            bus = iface
            if (first == null) first = now
            last = now
            val numeric = id.toLong(16)
            if (id.length == 3) {
                if (numeric > 0x7ff) return fail(invalid)
                if(!keepStandard){skipped++;continue}
            }
            if (numeric > 0x1fffffff) return fail(invalid)
            val elapsedMs = now.subtract(first).movePointRight(3).toLong()
            normalized.add("$elapsedMs " + id.uppercase(Locale.ROOT) + " " +
                data.uppercase(Locale.ROOT).chunked(2).joinToString(" "))
        }
        if (normalized.isEmpty()) return fail("Нет расширенных кадров CAN 29 бит")
        val text = normalized.joinToString("\n")
        if (text.length > TruckOfflineReview.MAX_INPUT) return fail("Нормализованная запись превышает лимит")
        return Result(text, skipped, null)
    }
}
