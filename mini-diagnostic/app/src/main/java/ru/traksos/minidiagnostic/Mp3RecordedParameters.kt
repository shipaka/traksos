package ru.traksos.minidiagnostic

import java.io.InputStream

/** Captured USB text only. Frame numbers establish order, not source identity. */
internal object Mp3RecordedParameters {
    data class Sample(val tx: Int, val rx: Int, val group: Mp3ParameterEvidence.Group, val bytes: List<Int>) {
        fun word(offset: Int) = bytes[offset] or (bytes[offset + 1] shl 8)
        fun hex() = bytes.joinToString(" ") { it.toString(16).uppercase().padStart(2, '0') }
    }

    private val byte = Regex("[0-9A-F]{2}")
    private val decimal = Regex("0|[1-9][0-9]{0,2}")

    fun read(input: InputStream): String? {
        val text = CdpActrosMp3RecordedReply.readAscii(input, TruckOfflineReview.MAX_INPUT) ?: return null
        return text.takeIf { CdpActrosMp3RecordedReply.parse(it) != null || analyze(it) != null || Mp3RecordedFaultSeries.analyze(it) != null }
    }

    private fun sample(tx: String, rx: String): Sample? {
        val pair = CdpActrosMp3RecordedReply.parsePair("$tx\n$rx") ?: return null
        val parts = pair.request.split('_')
        if (parts.size < 6 || parts.first() != "*608" || parts[3] != "F2" ||
            parts.drop(1).any { !byte.matches(it) }) return null
        val ecu = parts[2]
        val data = parts.drop(4).map { it.toInt(16) }
        val fields = when (parts[1]) {
            "87" -> {
                if (data.size != 7 || ecu !in setOf("A8","A4","89","02")) return null
                val width = when (data[0]) {
                    0x21 -> 2
                    0x22 -> if (ecu == "A4" || ecu == "A8") 3 else return null
                    else -> return null
                }
                if (data.drop(width).any { it != 255 }) return null
                data.take(width)
            }
            "83" -> if (ecu == "89" && data.size == 3 && data[0] == 0x22) data else return null
            "82" -> if (ecu == "BA" && data.size == 2 && data[0] == 0x21) data else return null
            "80" -> if (ecu == "91" && data.size == 4 && data[0] == 3 && data[1] == 0x22)
                data.drop(1) else return null
            else -> return null
        }
        if (!pair.reply.startsWith("*")) return null
        val values = pair.reply.drop(1).split(Regex("[ \\t]+")).map {
            if (!decimal.matches(it) || it.toInt() > 255) return null
            it.toInt()
        }
        val group = Mp3ParameterEvidence.match(ecu, fields.map { it.toByte() }.toByteArray(),
            values.map { it.toByte() }.toByteArray()) ?: return null
        if (group.reference) return null
        fun frame(line: String) = line.trim().split(Regex("[ \\t]+"))[1].toInt()
        return Sample(frame(tx), frame(rx), group, values.drop(fields.size))
    }

    fun analyze(text: String): List<String>? {
        if (text.length > 640 || text.any { it !in ' '..'~' && it !in "\r\n\t" }) return null
        val lines = text.trim().lines()
        if (lines.size !in 2..10 || lines.size % 2 != 0) return null
        val samples = lines.chunked(2).map { sample(it[0], it[1]) ?: return null }
        val ecu = samples.first().group.ecu
        if (samples.any { it.group.ecu != ecu } || samples.zipWithNext().any { it.first.rx >= it.second.tx }) return null
        val block = Mp3ParameterEvidence.blocks.single { it.ecu == ecu }
        val rows = mutableListOf(block.name + " · USB · пар " + samples.size)
        val previous = mutableMapOf<String, Sample>()
        for (s in samples) {
            val id = s.group.identifier
            val key = s.group.service.toString(16) + " " + id
            rows.add("Кадры " + s.tx + " → " + s.rx + " · " + key + " · " + s.hex())
            val before = previous.put(key, s)
            if (before != null) {
                val changed = s.bytes.indices.filter { s.bytes[it] != before.bytes[it] }.map { it + 1 }
                rows.add(if (changed.isEmpty()) "Без изменений" else "Изменились байты " + changed.joinToString())
            }
            if (s.bytes.all { it == 255 }) {
                rows.add("Только FF · значение не определено")
                continue
            }
            if (ecu == "A8" && key == "21 03" && s.word(3) == 501)
                rows.add("Байты 4–5 · 501 при чтении младшим байтом вперёд. Совпадает с журналом MR, модель не подтверждена.")
            if (s.bytes.size != 4 || !id.startsWith("1D")) continue
            val words = listOf(s.word(0), s.word(2)).joinToString(" / ") { if (it == 65535) "FFFF" else it.toString() }
            rows.add("Два слова U16 LE · " + words + " · без пересчёта")
            if (ecu !in setOf("A8", "89")) continue
            val priorId = (id.toInt(16) - 1).toString(16).uppercase()
            val prior = previous["22 " + priorId] ?: continue
            if (s.word(2) == 65535 || prior.word(0) == 65535) continue
            rows.add(if (prior.word(0) == s.word(2))
                "Байты 3–4 совпадают с байтами 1–2 группы " + priorId
                else "Перекрытие с группой " + priorId + " не подтверждено")
        }
        rows.add("Архив Actros MP3. Адрес взят из запроса. Единицы и назначение полей не установлены.")
        return rows
    }
}
