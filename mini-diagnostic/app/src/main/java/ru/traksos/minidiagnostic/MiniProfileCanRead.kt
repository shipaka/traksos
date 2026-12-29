package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** Manual cross-references and completed application payloads only. No transport dependency. */
internal object MiniProfileCanRead {
    // ISO 14229-1:2013, Annex C. Response encoding is manufacturer-specific.
    private val dids = linkedMapOf(
        "F187" to "номер запчасти", "F188" to "номер ПО", "F189" to "версия ПО",
        "F18A" to "поставщик ЭБУ", "F18C" to "серийный номер ЭБУ",
        "F191" to "номер аппаратуры изготовителя", "F192" to "номер аппаратуры поставщика",
        "F193" to "версия аппаратуры поставщика", "F194" to "номер ПО поставщика",
        "F195" to "версия ПО поставщика", "F197" to "система или тип двигателя"
    )
    fun didName(id: String) = if (id == "F181") "идентификация прикладного ПО" else dids[id]
    fun referenced(v: Variant, id: String) = when (id) {
        "F191" -> v.make == "Volvo" && v.opening.endsWith("_22_F1_91#")
        "F181" -> MiniProfileRouteNotes.functional(v) != null
        else -> false
    }
    private val full = Regex("(18|1C)DA[0-9A-F]{4}")
    private val actros = mapOf(
        "acm" to "нейтрализация", "ith" to "дополнительный отопитель", "tcm" to "КПП",
        "hvac" to "климат кабины", "cpc" to "управление силовым агрегатом", "tpm" to "давление в шинах",
        "asa" to "подруливающая ось", "ebs" to "тормоза Knorr или WABCO, сверить производителя",
        "eapu" to "подготовка воздуха Knorr", "icuc" to "приборная панель", "ms" to "обслуживание",
        "cgw" to "центральный шлюз", "com" to "интерфейс связи", "dcmd" to "дверь водителя",
        "dcmp" to "дверь пассажира", "msf" to "модульные переключатели", "sch" to "интерфейс шасси",
        "mcm" to "двигатель", "tcc" to "радио", "rcm" to "ретардер", "eis" to "замок зажигания",
        "sas" to "угол руля", "srs" to "пассивная безопасность"
    )
    // Renault T Euro VI, Communication bus architecture. Grid positions are not pin numbers.
    private val renault = mapOf(
        "ic" to "A03A C2b", "audio" to "A07 B2b", "tecu" to "A13B B6d",
        "dti8" to "A14 B3c", "dti11" to "A14 B3c", "dti13" to "A14 B3c",
        "ebs" to "A21 B6d", "alarm" to "A31 B2c", "tacho" to "A33 C2a",
        "ccm" to "A34B A2c", "bbm" to "A36 B2c", "ciom" to "A160 B2c",
        "hmiiom" to "A161 B2c", "fciom" to "A162 A2d", "cciom" to "A163 B6d",
        "rciom" to "A164 B8d", "ddm" to "A165L C3c / A165R A3c", "pdm" to "A165L C3c / A165R A3c",
        "vs" to "A169 B2c", "acm" to "A174B B6d", "lpos" to "A176 B1a",
        "apm" to "A177 B5d", "vmcu" to "A187 B2b", "fls" to "B238 B1d"
    )
    private val fh = mapOf(
        "tecu" to "A13A", "fas" to "A179L/R", "vs" to "A169", "alarm" to "A31",
        "tacho" to "A33", "ccm" to "A34B", "bbm" to "A36"
    )

    data class Route(val rate: String, val tx: String, val rx: String)
    fun route(v: Variant): Route? {
        if (v.excluded || "_citaro_" in v.name || !full.matches(v.key)) return null
        val speed = v.pattern.split('_').getOrNull(2) ?: return null
        if (speed != "250" && speed != "500") return null
        val tx = v.connection.requestId ?: return null
        if (v.connection.responseId != v.key || tx != v.key.take(4) + v.key.takeLast(2) + v.key.substring(4,6)) return null
        return Route(speed, tx, v.key)
    }

    fun model(v: Variant): String {
        if (route(v) == null) return ""
        val unit = v.name.substringAfter('_').substringBefore('_')
        return when (v.make) {
            "Mercedes-Benz" -> actros[unit]?.let {
                "Actros 4 WDB963/964 · ${unit.uppercase()} · $it. ACTIA указывает диагностику и данные ЭБУ. Версию блока сверить отдельно."
            }
            "Renault Trucks" -> if ("dseries" in v.name) null else renault[unit]?.let {
                "Для Renault T Euro VI · $it на схеме сети. Розетка X43 в секторе C2c схемы VMCU. Секторы не обозначают контакты. Проверить жгут конкретной машины."
            }
            "Volvo" -> if (v.model == "FE") null else fh[unit]?.let {
                "Для Volvo FH4 · ${unit.uppercase()} · $it по указателю компонентов. Проверить комплектацию."
            }
            "Scania" -> when {
                "coo8_" in v.name -> "COO8 · новое поколение с 2016 г. Сверить исполнение по спецификации шасси."
                "coo7_" in v.name && "coo6_" !in v.name -> "COO7 · P/G/R примерно с 2014 г. Проверить исполнение по шасси."
                "coo6_" in v.name && "coo7_" !in v.name -> "COO6 · ранние P/G/R. Проверить исполнение по шасси."
                else -> null
            }
            else -> null
        }.orEmpty()
    }

    private val didList = dids.entries.joinToString("\n") { (id, label) ->
        val bytes = id.chunked(2).joinToString(" ")
        "22 $bytes → 62 $bytes · $label"
    }
    fun services(v: Variant): String {
        if (route(v) == null) return ""
        if (v.make == "Scania") return "Для сравнения с KWP · 1A → 5A (ID), 17 → 57 или 18 → 58 (ошибки). " +
            "Параметры зависят от блока. Применимость проверять по записи выше."
        return "Только если подтверждён UDS. Адрес CAN не определяет протокол. Это данные сервиса без заголовков CDP+ и ISO-TP.\n" +
            "19 02 FF → 59 02 · список по всем поддерживаемым битам статуса. В ответе маска, затем по 3 байта кода и 1 байт статуса.\n" +
            "19 02 01 · последний тест выявил сбой. 19 02 08 · подтверждённые коды.\n" + didList
    }

    // Input: CAN: rate TX RX [reassembled response]. No PCI, padding or concatenation.
    data class Report(val route: Route, val summary: String)
    private val hex = Regex("[0-9A-F]+")
    fun read(text: String): Report? {
        if (text.length > 800 || !text.trim().startsWith("CAN:", true)) return null
        val fields = text.trim().substringAfter(':').trim().uppercase().split(Regex("\\s+"))
        if (fields.size < 3) return null
        val (speed, tx, rx) = fields
        if (speed !in setOf("250","500") || !full.matches(rx) ||
            tx != rx.take(4) + rx.takeLast(2) + rx.substring(4,6)) return null
        val data = fields.drop(3)
        if (data.size > 1 && data.any { it.length != 2 }) return null
        val body = data.joinToString("")
        val r = Route(speed,tx,rx)
        if (body.isEmpty()) return Report(r, "Совпадение по скорости и адресам. Ответ не указан.")
        if (body.length % 2 != 0 || !hex.matches(body)) return null
        val p = body.chunked(2)
        val info = when {
            body.startsWith("5902") && p.size >= 3 && (p.size - 3) % 4 == 0 -> {
                val mask = p[2].toInt(16)
                val records = p.drop(3).chunked(4)
                if (mask == 0 || records.any {
                    val status = it[3].toInt(16)
                    status == 0 || (status and mask) != status
                }) return null
                if (records.isEmpty()) "UDS · 59 02 · нет записей по запрошенной маске. Другие статусы не проверены."
                else "UDS · 59 02 · маска ${p[2]} · записей ${records.size}\n" +
                    records.joinToString("\n") { item ->
                        val status = item[3].toInt(16)
                        val flags = listOf(1 to "сбой теста", 2 to "сбой в этом цикле", 4 to "ожидает подтверждения",
                            8 to "подтверждена", 16 to "тест не завершён после сброса", 32 to "сбой после сброса",
                            64 to "тест не завершён в этом цикле", 128 to "запрошен индикатор")
                        item.take(3).joinToString("") + " · ${item[3]} · " +
                            flags.filter { (bit, _) -> (bit and status) != 0 }.joinToString(", ") { it.second }
                    }
            }
            p.first() == "57" && p.size >= 2 && speed == "250" && rx.startsWith("18DAFA") -> {
                val n = p[1].toInt(16)
                if (p.size != 2 + n * 10 || MiniProfileIndex.rows.none {
                    it.canRoute == r && it.connection.recordedId != null
                }) return null
                "Scania · 57 · записей по 10 байт в ответе: $n. Исполнение блока сверить по ID."
            }
            p.first() == "62" && p.size >= 4 -> {
                val id = body.substring(2,6)
                val label = didName(id) ?: return null
                "UDS · $id · $label · данных после DID: ${p.size - 3} байт"
            }
            p.first() == "5A" && p.size >= 3 && p[1] in setOf("80","8E","8F") ->
                "KWP · 5A ${p[1]} · ответ идентификации. Сверить маркер блока."
            p.first() == "7F" && p.size == 3 && p[1] in setOf("19","22","1A","17","18") ->
                if (p[2] == "78") "Ожидается ответ на ${p[1]}. Результата пока нет."
                else "Отрицательный ответ · сервис ${p[1]} · NRC ${p[2]}. Результат чтения неизвестен."
            else -> return null
        }
        return Report(r,info)
    }
}
