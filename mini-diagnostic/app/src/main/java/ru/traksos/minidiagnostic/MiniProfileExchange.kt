package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** One operator-associated, already delimited pair. No I/O or transport selection. */
internal object MiniProfileExchange {
    enum class Kind { IDENTIFICATION, TABLE, COUNT, SUPPORTED, NEGATIVE, PENDING }
    data class Result(
        val kind: Kind, val text: String,
        val route: MiniProfileCanRead.Route? = null,
        val part: String? = null,
        val kAddress: String? = null,
        val legacy: MiniProfileLegacyRead.Report? = null
    ) {
        fun accepts(v: Variant): Boolean = when {
            route != null -> v.canRoute == route
            kAddress != null -> v.make == "MAN" && v.state == "k3" && v.key == kAddress
            legacy != null -> legacy.matches(v)
            else -> false
        }
    }

    private val spaces = Regex("\\s+")
    private val normal = Regex("(18|1C)DA[0-9A-F]{4}")
    private val hex = Regex("[0-9A-F]+")
    private fun octets(s: String): List<String>? {
        val fields = s.trim().split(spaces)
        if (fields.size > 1 && fields.any { it.length != 2 }) return null
        val h = fields.joinToString("")
        return if (h.length % 2 == 0 && hex.matches(h)) h.chunked(2) else null
    }
    fun tagged(s: String): Boolean {
        val tag = s.substringBefore(':').trim().uppercase()
        return ':' in s && (tag in setOf("UDS","PGR") || ('>' in s && tag in setOf("KWP", "J1587")))
    }
    fun read(s: String): Result? {
        if (s.length > 800 || !tagged(s)) return null
        val parts = s.substringAfter(':').uppercase().split('>')
        if (parts.size != 2 || parts.any { it.isBlank() }) return null
        val (q, r) = parts.map { it.trim() }
        return when (s.substringBefore(':').trim().uppercase()) {
            "KWP" -> kwp(octets(q) ?: return null, octets(r) ?: return null)
            "J1587" -> legacy(q, r)
            "UDS" -> uds(q, r)
            "PGR" -> scania(q, r)
            else -> null
        }
    }

    // SAE J1587 A.128. The targeted MID must match the sender. For PID 243
    // the described component can be different and is looked up separately.
    private fun legacy(tx: String, rx: String): Result? {
        val q = octets(tx) ?: return null
        if (q.size != 5 || q[1] != "80") return null
        val mid = MiniProfileRouteNotes.fromFrame("J1587: $tx")?.mid ?: return null
        val p = octets(rx.substringBefore('+')) ?: return null
        val pos = if ('+' in rx) 3 else 1
        if (p.first().toInt(16) != mid || p.getOrNull(pos) != q[2]) return null
        val info = MiniProfileLegacyRead.read("J1587: $rx") ?: return null
        val kind = if (q[2] == "C2") Kind.TABLE else Kind.IDENTIFICATION
        return Result(kind, info.title, legacy = info)
    }

    private fun negative(sid: String, r: List<String>): Result? {
        if (r.size != 3 || r[0] != "7F" || r[1] != sid || r[2] == "00") return null
        return if (r[2] == "78") Result(Kind.PENDING, "Сервис $sid · NRC 78 · ждём итоговый ответ.")
            else Result(Kind.NEGATIVE, "Сервис $sid · отказ NRC ${r[2]}. Результат неизвестен.")
    }

    // ISO 14230-2 physical addressing, explicit source and destination, additive checksum.
    private fun frame(p: List<String>): List<String>? {
        if (p.size !in 6..260) return null
        val fmt = p[0].toInt(16)
        if (fmt !in 0x80..0xBF) return null
        val start = if (fmt == 0x80) 4 else 3
        val size = if (start == 4) p[3].toInt(16) else fmt and 63
        if (size < 2 || p.size != start + size + 1 ||
            (p.dropLast(1).sumOf { it.toInt(16) } and 255) != p.last().toInt(16)) return null
        return p.subList(start, p.lastIndex)
    }

    private fun kwp(tx: List<String>, rx: List<String>): Result? {
        val q = frame(tx) ?: return null
        val r = frame(rx) ?: return null
        if (tx[2] != "F0" || rx[1] != "F0" || tx[1] != rx[2] || tx[1] in setOf("F0", "FF")) return null
        val address = tx[1]
        val expected = when (q[0]) {
            "1A" -> if (q.size == 2) "5A" else return null
            "17" -> if (q.size == 3) "57" else return null
            "18" -> if (q.size == 4) "58" else return null
            else -> return null
        }
        val value = when {
            r[0] == "7F" -> negative(q[0], r) ?: return null
            r[0] != expected -> return null
            expected == "5A" -> {
                if (q[1] != r[1] || r.size < 3) return null
                Result(Kind.IDENTIFICATION, "5A ${r[1]} · данные идентификации, ${r.size - 2} байт. Версию блока сверить отдельно.")
            }
            else -> {
                val n = r[1].toInt(16)
                // Narrow 2-byte DTC + one raw status profile. Not the 10-byte Scania layout.
                if (n == 255 || r.size != 2 + n * 3) return null
                val rows = r.drop(2).chunked(3)
                if (rows.any { it[0]+it[1] in setOf("0000","FFFF") } ||
                    rows.distinctBy { it.take(2) }.size != rows.size) return null
                val lines = rows.joinToString("") { "\n${it[0]}${it[1]} · статус ${it[2]} HEX" }
                Result(Kind.TABLE, "$expected · записей в выборке $n. Формат 2+1 требует сверки с ЭБУ.$lines")
            }
        }
        return value.copy(text = "KWP · ЭБУ $address → F0 · ${value.text}", kAddress = address)
    }

    // Explicit PGR mode only. Two of the eight observed responders have no
    // recorded-ID row in the old catalogue. Reuse the actual reader's grammar.
    private val observed = setOf("00","0B","17","2F","30","1E","27","19")
    private fun scania(tx: String, rx: String): Result? {
        val a = tx.split(spaces, limit = 3)
        val b = rx.split(spaces, limit = 2)
        if (a.size != 3 || a[0] != "250" || b.size != 2) return null
        val id = b[0].takeLast(2)
        if (id !in observed || a[1] != "18DA${id}FA" || b[0] != "18DAFA$id") return null
        val request = octets(a[2])?.joinToString("") ?: return null
        if (request !in setOf("1A80","17FFFF")) return null
        val r = octets(b[1]) ?: return null
        val route = MiniProfileCanRead.Route("250",a[1],b[0])
        val title = "Scania · PGR · адрес $id"
        if (r[0] == "7F") {
            val value = negative(request.take(2),r) ?: return null
            return value.copy(text = "$title · ${value.text}",route = route)
        }
        val decimal = r.joinToString(" ",prefix = "*") { it.toInt(16).toString() }
        if (request == "1A80") {
            val profile = ScaniaS6.recordedProfile(id,decimal) ?: return null
            return Result(Kind.IDENTIFICATION,"$title · ${profile.title}. Маркеры опознаны. Список ошибок не получен.",route)
        }
        val codes = ScaniaS6.decode(decimal) ?: return null
        if (codes.any { it == "Код 0" || it == "Код 65535" }) return null
        val detail = codes.joinToString(", ") { it.removePrefix("Код ") }
        return Result(Kind.TABLE,"$title · 57 · записей ${codes.size}." +
            (if (detail.isEmpty()) "" else " Коды · $detail.") +
            " Идентификация и активность требуют сверки.",route)
    }

    private fun uds(tx: String, rx: String): Result? {
        val a = tx.split(spaces, limit = 3)
        val b = rx.split(spaces, limit = 2)
        if (a.size != 3 || b.size != 2 || a[0] !in setOf("250","500")) return null
        val (rate, request) = a
        val response = b[0]
        val q = octets(a[2]) ?: return null
        val r = octets(b[1]) ?: return null
        val regulated = q.take(3).joinToString("") in setOf("22F810","194233")
        val physical = when {
            response.matches(Regex("7E[89A-F]")) -> (response.toInt(16) - 8).toString(16).uppercase()
            normal.matches(response) -> {
                val tester = response.substring(4,6)
                val ecu = response.takeLast(2)
                if (ecu == tester || "FF" in listOf(ecu,tester)) return null
                response.take(4) + ecu + tester
            }
            else -> return null
        }
        val functional = regulated && ((request == "7DF" && response.length == 3) ||
            (request == "18DB33F1" && response.startsWith("18DAF1")))
        if (request != physical && !functional) return null
        val value = decode(q, r) ?: return null
        // Never derive a physical catalogue entry from a functional request.
        val route = if (functional || physical.length == 3) null
            else MiniProfileCanRead.Route(rate, request, response)
        return value.copy(text = "CAN $response · ${value.text}", route = route)
    }

    private fun decode(q: List<String>, r: List<String>): Result? {
        val key = q.joinToString("")
        if (q[0] == "22" && q.size == 3) {
            val did = key.drop(2)
            if (did in setOf("F18C","F190")) return null
            val label = if (did == "F810") "идентификатор протокола"
                else MiniProfileCanRead.didName(did) ?: return null
            if (r[0] == "7F") return negative("22",r)
            if (r.size < 4 || r[0] != "62" || r.subList(1,3) != q.drop(1)) return null
            if (did == "F810" && r.size != 4) return null
            val field = r.drop(3)
            val shown = if (did == "F810") "значение ${r[3]} HEX"
                else if (field.size <= 16 && field.all { it.toInt(16) in 32..126 }) {
                    val text = field.map { it.toInt(16).toChar() }.joinToString("").trim()
                    if (text.isBlank()) return null
                    "ASCII $text"
                } else "${field.size} байт"
            val part = if (did in setOf("F187","F191","F192") && shown.startsWith("ASCII "))
                shown.removePrefix("ASCII ").replace(" ","").takeIf { MiniOemLabelIndex.byPart(it) != null }
            else null
            return Result(Kind.IDENTIFICATION, "DID $did · $label · $shown. Список ошибок не получен.", part = part)
        }
        if (q[0] != "19" || q.size < 2) return null
        val service = q[1]
        when (service) {
            "01", "02" -> if (q.size != 3 || q[2] == "00") return null
            "0A" -> if (q.size != 2) return null
            "42" -> if (q.size != 5 || q[2] != "33" || q[3] == "00" || q[4] == "00") return null
            else -> return null
        }
        if (r[0] == "7F") return negative("19",r)
        if (r.size < 3 || r[0] != "59" || r[1] != service) return null
        val wwh = service == "42"
        if (wwh && (r.size < 6 || r[2] != "33" || r[5] != "04")) return null
        val available = r[if (wwh) 3 else 2].toInt(16)
        val mask = if (service == "0A") 255 else q[if (wwh) 3 else 2].toInt(16)
        if ((available and mask) == 0) return null
        if (service == "01") {
            if (r.size != 6) return null
            val n = (r[4]+r[5]).toInt(16)
            return Result(Kind.COUNT, "UDS · 59 01 · по маске ${q[2]} найдено $n. Формат ${r[3]}. Получено только количество.")
        }
        val severity = if (wwh) r[4].toInt(16) else 0
        if (wwh && (severity and q[4].toInt(16)) == 0) return null
        val rows = r.drop(if (wwh) 6 else 3).chunked(if (wwh) 5 else 4)
        val seen = mutableSetOf<String>()
        val lines = mutableListOf<String>()
        for (row in rows) {
            if (row.size != (if (wwh) 5 else 4)) return null
            val status = row.last().toInt(16)
            if ((status and available) != status || (service != "0A" && (status and mask) == 0)) return null
            if (wwh) {
                val value = row.first().toInt(16)
                if ((value and severity) != value || (value and q[4].toInt(16)) == 0) return null
            }
            val code = row.takeLast(4).take(3).joinToString("")
            if (code in setOf("000000","FFFFFF") || !seen.add(code)) return null
            lines += "\n$code · статус ${row.last()}" + if (wwh) " · класс/тяжесть ${row[0]} HEX" else " HEX"
        }
        val title = when (service) {
            "0A" -> "UDS · 59 0A · поддерживаемые коды. Это не число неисправностей"
            "42" -> "WWH-OBD · 59 42 · выбросы, группа 33, маски ${q[3]} и ${q[4]}"
            else -> "UDS · 59 02 · выборка по маске ${q[2]}"
        }
        return Result(if (service == "0A") Kind.SUPPORTED else Kind.TABLE,
            "$title · записей ${rows.size}." + lines.joinToString(""))
    }
}
