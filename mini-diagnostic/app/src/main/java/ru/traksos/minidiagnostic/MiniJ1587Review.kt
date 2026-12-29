package ru.traksos.minidiagnostic

import java.util.Locale

// One line is one explicit observation. Never pair separate lines by time or by MID.
// Raw fields, VIN, serial and software strings are not retained in the result.
internal object MiniJ1587Review {
    data class Finding(
        val text: String, val origin: String, val error: Boolean = false,
        val links: List<MiniEatonJ1587.Link> = emptyList()
    )
    private data class Parameter(val mid: Int, val pid: Int, val data: List<Int>)
    private data class Request(val from: Int, val target: Int?, val pid: Int)
    private val spaces = Regex("\\s+")
    private val octets = Regex("[0-9a-fA-F]+")
    private val canId = Regex("[0-9a-fA-F]{8}")
    private fun bytes(s: String, limit: Int): List<Int>? {
        val parts = s.trim().split(spaces)
        if (parts.size > 1 && parts.any { it.length != 2 }) return null
        val h = parts.joinToString("")
        if (h.length !in 2..(limit*2) || h.length%2 != 0 || !octets.matches(h)) return null
        return h.chunked(2).map { it.toInt(16) }
    }
    private fun checked(raw: String): List<Int>? {
        val f = bytes(raw, 21) ?: return null
        return f.takeIf { it.size >= 3 && it[0] >= 128 && (it.sum() and 255) == 0 }
    }
    private fun request(s: String): Request? {
        val b = checked(s) ?: return null
        val page = b[1] == 255
        val offset = if (page) 2 else 1
        val addressed = b[offset] == 128
        if ((!addressed && b[offset] != 0) || b.size != offset + (if (addressed) 4 else 3)) return null
        val target = if (addressed) b[offset+2] else null
        if (target != null && (target < 128 || target == b[0])) return null
        val low = b[offset+1]
        if (low in setOf(0,128,192,254,255)) return null
        return Request(b[0], target, low + if (page) 256 else 0)
    }

    private fun fields(s: String): List<Parameter>? {
        if ('+' in s) {
            val chunks = s.split('+')
            if (chunks.size !in 2..16) return null
            val frames = chunks.map { (bytes(it,21) ?: return null).map(Int::toByte).toByteArray() }
            return TruckJ1587.joinSections<List<Parameter>?>(frames, setOf(194,234,237,243),
                { null }, { null }) { mid, pid, data -> listOf(Parameter(mid,pid,data)) }
        }
        val f = checked(s) ?: return null
        val page = if (f[1] == 255) 256 else 0
        var pos = if (page == 0) 1 else 2
        val end = f.lastIndex
        val result = mutableListOf<Parameter>()
        while (pos < end) {
            val low = f[pos++]
            if (low in setOf(0,128,192,254,255)) return null
            val length = when (low) {
                in 1..127 -> 1
                in 129..191 -> 2
                else -> if (pos < end) f[pos++] else return null
            }
            if (pos+length > end) return null
            result.add(Parameter(f[0],page+low,f.subList(pos,pos+length)))
            pos += length
        }
        return result.takeIf { it.isNotEmpty() }
    }

    private fun measure(p: Parameter, key: String): String? {
        if (p.data.size !in 1..4 || p.data.all { it == 255 }) return null
        val n = p.data.foldIndexed(0L) { i, total, v -> total or (v.toLong() shl (8*i)) }
        fun unit(factor: Double, u: String): String =
            String.format(Locale.ROOT,"%.3f",n*factor).trimEnd('0').trimEnd('.') + " " + u
        return when (p.pid) {
            158,168 -> unit(0.05, "В")
            160,161,187,188,189,190,191 -> unit(0.25, "об/мин")
            235,246,247 -> if (p.data.size == 4) unit(0.05,"ч") else null
            245 -> if (p.data.size == 4) unit(0.1,"мили") else null
            439,440 -> if (key == "vol") unit(0.125,"кПа") else null
            else -> null
        }
    }

    private fun suggestions(key: String, candidates: List<String>): String {
        if (key.isNotEmpty() || candidates.isEmpty()) return ""
        return " · По справочнику подходят " + candidates.distinct().joinToString(", ") {
            MiniJ1587Index.editions.getValue(it).name
        } + ". Сверьте исполнение."
    }

    private fun report(p: Parameter, key: String, context: String): List<Finding>? {
        val mid = p.mid
        val pid = p.pid
        val known = MiniJ1587Index.select(key,mid,pid)
        val block = MiniJ1587Index.blocks.singleOrNull { it.key == key && it.mid == mid }
        val candidates = if (key.isEmpty() && pid != 243) MiniJ1587Index.blocks.filter {
            it.mid == mid && pid in it.pids
        }.map { it.key } else emptyList()
        val source = "J1708 / J1587 · MID $mid · PID $pid" +
            (block?.let { " · " + it.title }.orEmpty()) + context + suggestions(key,candidates)
        fun item(text: String) = listOf(Finding(text, source))
        when (pid) {
            194 -> {
                val table = TruckJ1587.decodeParameter(mid,pid,p.data) as? LegacyTruckCapture.Table ?: return null
                if (table.codes.isEmpty()) return item("Пустая таблица только от MID $mid")
                return table.codes.map { row ->
                    val id = if (row.kind == LegacyIdKind.EXPANDED_UNRESOLVED)
                        "Расширенный PID " + (256+row.identifier) + " · FMI не определён"
                        else "${row.kind} ${row.identifier} · FMI ${row.fmi}"
                    val status = if (row.active) "активная" else "неактивная"
                    Finding("$id · $status" + row.occurrence?.let { " · повторов $it" }.orEmpty(),
                        source, links = MiniEatonJ1587.match(key,mid,row))
                }
            }
            243 -> {
                val identity = TruckJ1587.decodeParameter(mid,pid,p.data) as? LegacyTruckCapture.Component ?: return null
                val candidate = if (mid == 128 && identity.subject == 128 && identity.make == "CTRPL")
                    MiniJ1587Index.engineModels[identity.model] else null
                val hint = when {
                    candidate == null -> ""
                    key.isNotEmpty() && candidate != key -> " · обозначение расходится с выбранным исполнением"
                    else -> " · возможное исполнение по PID 243"
                }
                val detail = candidate?.let { " · " + MiniJ1587Index.editions.getValue(it).name }.orEmpty()
                return listOf(Finding("${identity.make} · ${identity.model} · компонент MID ${identity.subject}" + hint,source + detail))
            }
            234,237 -> {
                if (p.data.isEmpty() || p.data.any { it !in 32..126 }) return null
                val value = p.data.map(Int::toChar).joinToString("").trim()
                if (value.isEmpty()) return null
                if (pid == 237) return item("Идентификатор машины · ${p.data.size} байт · скрыт")
                val parts = value.split('*')
                if (parts.any { it.isBlank() }) return null
                return item("ПО · полей ${parts.size} · ${p.data.size} байт · содержимое скрыто")
            }
        }
        if (pid in setOf(235,245,246,247) && p.data.size != 4) return null
        if (known == null) return item("PID $pid · ${p.data.size} байт · нет привязки для выбранного исполнения")
        val label = MiniJ1587Index.names.getValue(pid)
        val value = measure(p,key) ?: "поле ${p.data.size} байт, без пересчёта"
        return item("$label · $value")
    }

    private fun dm(line: String, key: String): List<Finding>? {
        val idText = line.substringBefore('#').trim()
        if (!canId.matches(idText)) return null
        val id = idText.toLong(16)
        if (id > 0x1FFFFFFFL) return null
        val sa = (id and 255L).toInt()
        val pgn = (id ushr 8).toInt() and 0x3FFFF
        val data = bytes(line.substringAfter('#'),8) ?: return null
        if (data.size != 8) return null
        val result = TruckJ1939.decode(pgn,sa,data.map(Int::toByte).toByteArray()) ?: return null
        val source = "J1939 · PGN $pgn · SA $sa"
        val status = if (pgn == 65226) "DM1" else "DM2"
        if (result.explicitNoCodes) return listOf(Finding("$status · пустая запись источника SA $sa",source))
        return result.codes.map { code ->
            val matches = if (sa == 3 && code.spn != null)
                MiniEatonJ1587.entries.filter { it.spn == code.spn && it.fmi == code.fmi }
            else emptyList()
            Finding("$status · SPN " + (code.spn?.toString() ?: "не установлен") + " · FMI " + code.fmi,
                source + suggestions(key,matches.map { it.key }), links = matches.filter { it.key == key })
        }
    }

    private fun read(line: String, key: String): List<Finding>? {
        if ('#' in line) return dm(line,key)
        val pair = line.split('>')
        if (pair.size > 2) return null
        val query = if (pair.size == 2) request(pair.first()) ?: return null else null
        if (pair.size == 1) {
            val singleQuery = request(line)
            if (singleQuery != null) {
                val target = singleQuery.target?.let { "для MID $it" } ?: "для всех"
                val label = MiniJ1587Index.names[singleQuery.pid]?.let { " · $it" }.orEmpty()
                val block = MiniJ1587Index.blocks.singleOrNull { it.key == key && it.mid == singleQuery.target }
                val role = block?.let { " · " + it.title }.orEmpty()
                return listOf(Finding("Запрос PID ${singleQuery.pid} $target$label · ответ не указан",
                    "J1708 / J1587 · отправитель MID ${singleQuery.from}" + role))
            }
        }
        val parsed = fields(pair.last()) ?: return null
        if (query != null && (parsed.none { it.pid == query.pid } || parsed.any { it.mid == query.from ||
                (query.target != null && it.mid != query.target) })) return null
        val out = mutableListOf<Finding>()
        for (p in parsed) {
            val hint = when {
                query == null -> ""
                p.pid != query.pid -> " · попутное поле"
                query.target == null -> " · общий запрос, связь с ответом не доказана"
                else -> " · MID и PID совпали с запросом"
            }
            out.addAll(report(p,key,hint) ?: return null)
        }
        return out
    }

    fun inspect(input: String, key: String = ""): List<Finding> {
        if (input.isBlank()) return emptyList()
        if (input.length > 16384 || input.lineSequence().take(129).count() > 128)
            return listOf(Finding("Допустимо до 128 строк и 16 384 символов","Размер ввода",true))
        val out = mutableListOf<Finding>()
        for ((i,line) in input.lineSequence().withIndex()) {
            if (line.isBlank()) continue
            val items = read(line.trim(), key)
            if (items == null) out.add(Finding("Проверьте границы, адреса, формат, длину и сумму","Строка " + (i+1),true))
            else items.forEach { out.add(it.copy(origin = "Строка ${i+1} · " + it.origin)) }
        }
        return out
    }
}
