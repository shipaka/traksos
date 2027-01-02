package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** Display and offline search only. Never feed these fields to a transport. */
internal data class MiniConnection(
    val method: String,
    val address: String,
    val check: String,
    val instructions: String,
    val requestId: String? = null,
    val responseId: String? = null,
    val mid: Int? = null,
    val comparison: String? = null,
    val recordedId: String? = null
) {
    val lines get() = listOf(method, address, check, instructions)
}

internal object MiniProfileConnections {
    // Mini-Links P9–P16, V11 lines 432–972. Keys are complete openings.
    private val scaniaIds = mapOf(
        "00" to "EMS S6", "0B" to "BMS EBS5", "17" to "ICL ICL2",
        "2F" to "ECAS CAN2", "30" to "APS", "1E" to "CUV 1.00",
        "27" to "COO COO7x", "19" to "ACC ACC1"
    ).mapKeys { (id, _) -> "*66A_1_250_18DA${id}FA_18DAFA${id}_000_0" }
    // Comparison only, including secondary SIMs. No change to MiniProfileIndex.matches.
    private val comparisons = miniObservedOpenings.filter { it.isNotBlank() } + listOf(
        "*66A_1_250_18DA00FA_18DAFA00_000_0",
        "*66A_1_500_1CDA00FA_1CDAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400"
    )
    private val normal = Regex("(18|1C)DA[0-9A-F]{4}")
    private val shortScania = Regex("[0-9A-F]{2}")

    fun describe(v: Variant): MiniConnection {
        if (v.excluded) return MiniConnection("Исключено", v.ref, "Вне грузового поиска", "Подключение отключено")
        return when {
            v.pattern == "*" && v.make in setOf("Renault Trucks", "Volvo") -> legacy(v)
            v.state == "conflict" -> MiniConnection("MAN · K-line · конфликт",
                "Ключ ${v.key} расходится с адресом 2A в шаблоне.",
                "Проверить исходную запись EBS5 и SIM.", "Не подключать по этому шаблону.")
            v.state == "k3" -> MiniConnection("K-line · K3 по шаблону",
                "ЭБУ ${v.key} · тестер F0",
                "Открытие из шаблона · *6${v.pattern}\nОтвет и запрос ID не записаны.",
                "Сверить K3 со схемой переходника MAN и машины. Нужна запись открытия и ответа именно этого блока.")
            v.make == "ZF" -> MiniConnection("ZF AS Tronic 2 · MAN · семейство *63A",
                "Ключ 18 · адрес на линии неизвестен", "Сопоставить со строкой *6${v.pattern} в журнале.",
                "Уточнить разъём и переходник КПП по схеме MAN. Номер контакта из 1C не выводить.")
            v.pattern.startsWith("25_07_") -> MiniConnection("Mercedes-Benz · семейство *625",
                "Ключ 9D · поле 07", "Нужны полная команда и ID отопителя.",
                "Сверить разъём по схеме машины. Не переносить сеанс *644 с Actros MP3.")
            else -> can(v)
        }
    }

    private fun legacy(v: Variant): MiniConnection {
        val n = v.key.toInt(16)
        // 0xAB (171) is insufficient to identify a Volvo instrument cluster.
        if (v.state != "mid" && MiniProfileEvidence.mid(v) == null)
            return MiniConnection("Volvo · приборы", "Ключ ${v.key} · MID не установлен",
                "Нужна запись идентификации приборной панели.", "Уточнить линию по схеме этой версии панели.")
        val basis = if (v.state == "mid") "по имени и ключу" else "кандидат по роли и ключу"
        val source = v.reference.ifBlank { "MID $n · $basis · назначение по справочнику не установлено" }
        val socket = when {
            v.make == "Renault Trucks" ->
                "Только для DXi с EOBD по схеме Renault Trucks (с 2006) · J1587-1 на 12 (+, провод 0010) и 13 (−, 0011). "
            v.model in setOf("FM7","FM10","FL6") ->
                "Для 8-контактной DC по Volvo 20 024405 только EB25 → 2 и EB26 → 3. Ранний вариант опроса двигателя MID 128 выбирайте в каталоге по году. Не использовать 4/7 или OBD-16. "
            v.model in setOf("FM", "FH") ->
                "По схеме X01 Version 2 для Volvo FH/FM J1708 идёт на 2/3. Встречается другая колодка с 4 (+) и 7 (−). Не переносить её распиновку на X01 или OBD-16. "
            else -> ""
        }
        return MiniConnection("J1587 · источник 0x${v.key}", source,
            "Если есть сообщения от MID $n, сверить PID 243 (компонент), 234 (ПО), 194 (коды и счётчики).",
            socket + "Проверить наличие J1708 и пару A/B по схеме разъёма. При подтверждении сверить запись на 9600 бит/с. Команда CDP+ для этого варианта не установлена.",
            mid = n)
    }

    private fun can(v: Variant): MiniConnection {
        val rate = v.pattern.split('_')[2]
        val family = when (v.pattern.take(2)) {
            "68" -> "*668"
            "6A" -> "*66A"
            else -> "семейство *66… не уточнено"
        }
        val method = "CAN · $rate кбит/с · $family"
        val point = when {
            v.make == "Mercedes-Benz" && v.model != "Unimog" && v.key.startsWith("18DAF1") && v.key.length == 8 ->
                "Только Actros 963 (09.2011) · X100.16 справа в ногах пассажира. CAN 10 ведёт к шлюзу A2. Это номер сети, не контакта. "
            v.make == "MAN" && v.model == "TGX" ->
                "Для TGX по схеме T160 (2012) проверить HD-OBD 6/14. Доступ к данному ЭБУ через эту пару не установлен. "
            else -> ""
        }
        val guide = point + "Сверить CAN H/L и скорость по схеме машины и кабеля. Сравнить оба ID в журнале. Полное открытие для варианта не подтверждено."
        if (v.key.startsWith("1F40")) return MiniConnection(method,
            "ID из каталога ${v.key}", "Для 1F40 нужен исходящий кадр. Адрес запроса неизвестен.", guide,
            responseId = v.key)
        val short = v.make == "Scania" && shortScania.matches(v.key)
        val rx = when {
            normal.matches(v.key) -> v.key
            short && v.pattern == "6A_1_250_*" -> "18DAFA" + v.key
            short && v.pattern == "6A_1_500_1CDA00FA_*" && v.key == "00" -> "1CDAFA00"
            else -> return MiniConnection(method, "Ключ ${v.key} · полная пара ID неизвестна",
                "Нужен журнал с адресами запроса и ответа для SIM ${v.sim}. Не обрезать ключ.", guide)
        }
        // ISO 15765 normal fixed addressing, retain priority. Never swap arbitrary CAN IDs.
        val ecu = rx.takeLast(2)
        val tester = rx.substring(4,6)
        val tx = MiniProfileEvidence.request(v) ?: (rx.take(4) + ecu + tester)
        val basis = when {
            v.opening.isNotEmpty() -> "из записи"
            short -> "гипотеза по короткому ключу Scania"
            v.pattern.endsWith("_${tx}_*") -> "по шаблону и ключу"
            else -> "расчёт при адресации Normal Fixed"
        }
        val address = "ЭБУ $ecu · тестер $tester · $basis\nЗапрос $tx → ответ $rx"
        val comparison = if (v.opening.isEmpty() && v.make in setOf("Scania", "Volvo")) {
            comparisons.singleOrNull { it.startsWith("${family}_1_${rate}_${tx}_${rx}_") }
        } else null
        val marker = scaniaIds[v.opening]
        val check = when {
            comparison != null -> "Только для сравнения · CAN 6/14 в журнале, вариант не установлен.\n$comparison"
            v.opening.isEmpty() -> "Сверить идентификатор ЭБУ до выбора профиля. Ответ не подтверждён."
            v.make == "Volvo" -> "Внутри *668 запрос 22 F1 91. Ожидался 62 F1 91 с данными, получен *255. ID не подтверждён."
            marker != null -> "В записи *608_1A_80 → 5A 80 · $marker. Чтение *608_17_FF_FF → 57 N + 10×N. Проверить исполнение блока."
            else -> "В записи *608_1A_80. Ответ 5A 80 с данными не подтверждён."
        }
        val how = if (v.opening.isEmpty()) guide else
            "В записи CDP+ · CAN 6/14, завершение *607. Сверить разъём, скорость и ID блока. Совпадение открытия не определяет модель."
        return MiniConnection(method, address, check, how, tx, rx, comparison = comparison, recordedId = marker)
    }
}
