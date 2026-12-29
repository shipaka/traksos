package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** Manual and trace references only. No CDP command construction or driver selection. */
internal object MiniProfileRouteNotes {
    private val volvoIds = setOf("1F40F210", "1F40F211")
    private fun volvo(v: Variant) = v.make == "Volvo" && v.key in volvoIds &&
        v.sim == "1" && v.pattern == "68_1_500_*" && !v.excluded

    fun functional(v: Variant) = if (volvo(v)) "1F41FFF2" else null

    fun identification(v: Variant): String = when {
        volvo(v) -> "Пример Volvo, CN111984304B, табл. 1 · CAN 500 кбит/с. " +
            "Общий ID 1F41FFF2, данные 02 3E 00 00 00 00 00 00. Ответ ${v.key} с 02 7E 00 указывает на " +
            (if (v.key == "1F40F210") "двигатель" else "нейтрализацию") +
            ". Для версии ПО приведено 22 F1 81 → 62 F1 81. Адреса индивидуального запроса в описании расходятся. " +
            "Это пример формата, исполнение ЭБУ и команда CDP+ не подтверждены."
        v.make == "Allison" && v.name == "8hdallison_gen5_styr" && v.sim == "1" &&
            v.key == "18DAF903" && v.pattern == "6*_1_500_*" ->
            "Allison Gen 5, ПО 2014 · DOC использует UDS по ISO 15765, PGN 55808. " +
            "Тестер F9 → TCM 03, запрос 18DA03F9, ответ 18DAF903. " +
            "Отдельно в J1939 сверить SA 03, PGN 65259 (компонент), 65242 (ПО), 65226 (активные ошибки DM1). " +
            "Пара подтверждена документацией, открытие CDP+ неизвестно."
        v.make == "MAN" && v.state == "k3" ->
            "При физической адресации KWP 2000 сверить ответ на F0 от ${v.key}. " +
            (if (v.pattern.endsWith("_3E")) "3E в конце шаблона соответствует TesterPresent, идентификацию он не даёт. "
             else "В шаблоне Highline три байта данных, 3E внутри нельзя считать отдельной командой. ") +
            "В журнале искать пары сервисов 1A → 5A (ID), 17 → 57 или 18 → 58 (ошибки). Поддержка блоком не проверена."
        else -> ""
    }

    fun connector(v: Variant): String = when {
        v.make == "MAN" && v.state != "conflict" && !v.excluded ->
            "TGS/TGX · X200 HD-OBD 16 под откидной крышкой со стороны пассажира, ниже центральной электрики. " +
            (if (v.state == "k3") "K-line на контакте 3. Сверить распределитель X2544 и переходник."
             else "По схеме розетки CAN H на 6, CAN L на 14. Сверить сеть и скорость с документацией шасси.") +
            " Доступ к этому ЭБУ через розетку требует проверки."
        v.make == "ZF" && v.name.endsWith("zf_astronic2_man") ->
            "ZF AS Tronic · руководство 1328 765 101, с. 3-22. Для K-line по ISO 14230-1 указаны ISO 9141 и KWP 2000. " +
            "Через CAN силового агрегата возможен отдельный обмен J1939 с ограниченным набором сообщений. " +
            "Определить линию по жгуту КПП и схеме MAN. Привязка *63A к конкретной линии неизвестна."
        v.make == "Allison" && v.name == "8hdallison_gen5_styr" ->
            "Для североамериканского MY2016 с основной сетью 500 кбит/с проверить зелёную J1939-13 Type 2. " +
            "По SIL 01-TR-16 производитель мог вывести сеть через CAN1 или CAN2 блока. " +
            "Выбор по схеме шасси. Скорость 250 кбит/с в режиме загрузчика не подтверждает рабочий маршрут SIM 2."
        else -> ""
    }

    // One explicitly tagged complete frame. Return only the address, never store the payload.
    private val octets = Regex("(?:[0-9a-fA-F]{2}\\s*)+")
    private val parameters = setOf(194, 234, 243)
    data class Source(val mid: Int? = null, val ecu: String? = null) {
        fun accepts(v: Variant) = when {
            mid != null -> v.connection.mid == mid
            ecu != null -> v.make == "MAN" && v.state == "k3" && v.key == ecu
            else -> false
        }
    }

    fun fromFrame(query: String): Source? {
        if (query.length > 800) return null
        val data = query.substringAfter(':', "").trim()
        if (!octets.matches(data)) return null
        val b = data.filterNot { it.isWhitespace() }.chunked(2).map { it.toInt(16) }
        return when (query.substringBefore(':').trim().uppercase()) {
            "J1587" -> {
                if (b.size !in 4..21 || b[0] < 128 || (b.sum() and 255) != 0) return null
                if (b[1] == 128) {
                    if (b.size != 5 || b[2] !in parameters || b[3] < 128 || b[0] == b[3]) return null
                    Source(mid = b[3])
                } else {
                    if (b[1] !in parameters || b[2] != b.size - 4 || (b[2] == 0 && b[1] != 194)) return null
                    Source(mid = b[0])
                }
            }
            "KWP" -> {
                if (b.size !in 6..260 || b[0] !in 0x80..0xBF || b[1] != 0xF0) return null
                val start = if (b[0] == 0x80) 4 else 3
                val length = if (start == 4) b[3] else b[0] and 63
                if (length < 2 || start + length + 1 != b.size || b[start] !in setOf(0x5A,0x57,0x58)) return null
                if ((b.dropLast(1).sum() and 255) != b.last()) return null
                Source(ecu = b[2].toString(16).uppercase().padStart(2, '0'))
            }
            else -> null
        }
    }
}
