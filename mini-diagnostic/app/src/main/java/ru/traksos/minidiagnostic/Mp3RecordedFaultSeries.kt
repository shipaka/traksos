package ru.traksos.minidiagnostic

/** Offline list/detail correlation. A status byte is never a diagnosis. */
internal object Mp3RecordedFaultSeries {
    private val spaces = Regex("[ \\t]+")
    private val decimal = Regex("0|[1-9][0-9]{0,2}")
    private data class Snapshot(
        val codes: List<String>,
        val status: Map<String, Int>,
        val details: MutableMap<String, List<Int>> = linkedMapOf()
    )

    private fun hex(value: Int) = value.toString(16).uppercase().padStart(2, '0')

    // Observed only in the nine-byte detail body of these three MP3 profiles.
    // 23/23 tails were calendar-compatible, but year and time base are unknown.
    fun possibleTime(tail: List<Int>): String? {
        if (tail.size != 4) return null
        val (month, dayTicks, hour, minute) = tail
        if (month !in 1..12 || dayTicks % 4 != 0 || hour !in 0..23 || minute !in 0..59) return null
        val day = dayTicks / 4
        val limit = when (month) {
            2 -> 29
            4, 6, 9, 11 -> 30
            else -> 31
        }
        if (day !in 1..limit) return null
        fun pad(value: Int) = value.toString().padStart(2, '0')
        return pad(day) + "." + pad(month) + " " + pad(hour) + ":" + pad(minute)
    }

    fun analyze(text: String): List<String>? {
        if (text.length > TruckOfflineReview.MAX_INPUT ||
            text.any { it !in ' '..'~' && it !in "\r\n\t" }) return null
        val lines = text.trim().split(Regex("\\r?\\n"))
        if (lines.size !in 4..28 || lines.size % 2 != 0) return null
        val history = mutableListOf<Snapshot>()
        var frame = 0
        var selected: CdpActrosMp3RecordedReply.Profile? = null
        for ((tx, rx) in lines.chunked(2)) {
            val input = tx + "\n" + rx
            val pair = CdpActrosMp3RecordedReply.parsePair(input) ?: return null
            if (tx.trim().split(spaces)[1].toInt() <= frame) return null
            frame = rx.trim().split(spaces)[1].toInt()
            val profile = CdpActrosMp3RecordedReply.Profile.find(pair.request)
            if (profile != null) {
                if (history.size >= 2 || (selected != null && selected != profile)) return null
                val parsed = CdpActrosMp3RecordedReply.parse(input) ?: return null
                selected = profile
                val words = pair.reply.split(spaces)
                val status = parsed.codes.mapIndexed { i, code ->
                    code to words[4 + i * profile.width].toInt()
                }.toMap()
                history.add(Snapshot(parsed.codes, status))
                continue
            }
            val list = history.lastOrNull() ?: return null
            val prefix = when (selected) {
                CdpActrosMp3RecordedReply.Profile.SUSPENSION -> "*608_80_91_F2_03_17_"
                CdpActrosMp3RecordedReply.Profile.FM -> "*608_83_3D_F2_17_"
                CdpActrosMp3RecordedReply.Profile.GM -> "*608_83_BA_F2_17_"
                else -> return null
            }
            val words = pair.reply.split(spaces)
            if (words.size != 11 || words[0] != "*87" || words[1] != "1") return null
            val bytes = words.drop(2).map {
                if (!decimal.matches(it) || it.toInt() > 255) return null
                it.toInt()
            }
            val hi = hex(bytes[0])
            val lo = hex(bytes[1])
            val code = hi + lo
            if (pair.request != prefix + hi + "_" + lo || code !in list.status || code in list.details)
                return null
            list.details[code] = bytes.drop(2)
        }
        val block = selected ?: return null
        val rows = mutableListOf(block.block + " · списков " + history.size)
        history.forEachIndexed { index, list ->
            rows.add("Список " + (index + 1) + " · кодов " + list.codes.size + " · подробных ответов " + list.details.size)
            for (code in list.codes) {
                val status = list.status.getValue(code)
                val detail = list.details[code]
                val info = if (detail == null) "" else {
                    val check = if (detail.first() == status) "совпадает" else "расхождение"
                    " · ответ 57 · " + hex(detail.first()) + " (" + check + ") · " +
                        detail.drop(1).joinToString(" ") { hex(it) }
                }
                rows.add(code + " · байт состояния " + hex(status) + info)
                if (detail != null && detail.first() == status) {
                    possibleTime(detail.takeLast(4))?.let {
                        rows.add("Возможная отметка ЭБУ · $it · гипотеза без года и часового пояса")
                    }
                }
            }
        }
        if (history.size == 2) {
            val (a, b) = history
            fun show(label: String, codes: List<String>) =
                rows.add(label + " · " + codes.joinToString().ifEmpty { "нет" })
            show("Остались", a.codes.filter { it in b.status })
            show("Только в первом", a.codes.filterNot { it in b.status })
            show("Только во втором", b.codes.filterNot { it in a.status })
            show("Изменился байт состояния", a.codes.filter { it in b.status && a.status[it] != b.status[it] })
        }
        rows.add("Сверка записей USB. Отсутствие кода во втором списке не подтверждает ремонт. Значение битов состояния зависит от блока.")
        return rows
    }
}
