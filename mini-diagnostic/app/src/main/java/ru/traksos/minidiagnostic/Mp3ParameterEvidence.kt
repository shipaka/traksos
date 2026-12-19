package ru.traksos.minidiagnostic

/** USB archives only. No raw identifiers, vehicle commands or guessed physical values. */
internal object Mp3ParameterEvidence {
    data class Group(
        val ecu: String, val service: Int, val identifier: String,
        val bytes: Int, val first: Int, val second: Int, val variants: Int
    ) {
        val reference get() = service == 0x22 && identifier.startsWith("F1")
        fun line(): String {
            val kind = if (reference) "служебная" else "на проверке"
            val change = if (variants > 1) " · вариантов $variants" else ""
            return "${service.toString(16)} $identifier · $bytes Б · $first/$second · $kind$change"
        }
    }

    val catalog = listOf(
        Group("02", 0x21, "03", 5, 0, 6, 1),
        Group("15", 0x22, "F186", 16, 0, 1, 1),
        Group("3D", 0x22, "F186", 16, 0, 20, 1),
        Group("40", 0x22, "F186", 16, 0, 13, 1),
        Group("40", 0x22, "F1E1", 11, 0, 9, 1),
        Group("89", 0x21, "03", 5, 0, 5, 1),
        Group("89", 0x22, "1D01", 4, 0, 6, 1),
        Group("89", 0x22, "1D02", 4, 0, 4, 1),
        Group("89", 0x22, "1D03", 4, 0, 13, 1),
        Group("91", 0x22, "1D01", 6, 0, 4, 2),
        Group("91", 0x22, "1E04", 1, 0, 19, 1),
        Group("91", 0x22, "F186", 16, 0, 39, 1),
        Group("91", 0x22, "F188", 17, 0, 3, 1),
        Group("91", 0x22, "F190", 17, 0, 3, 1),
        Group("91", 0x22, "F191", 12, 0, 8, 1),
        Group("91", 0x22, "F1E1", 4, 0, 3, 1),
        Group("A4", 0x21, "03", 5, 10, 9, 1),
        Group("A4", 0x22, "1D02", 4, 13, 6, 2),
        Group("A4", 0x22, "1D04", 4, 49, 19, 2),
        Group("A4", 0x22, "1D06", 4, 0, 18, 1),
        Group("A4", 0x22, "1D08", 4, 0, 7, 1),
        Group("A4", 0x22, "1D0A", 4, 0, 21, 1),
        Group("A8", 0x21, "03", 5, 2, 19, 1),
        Group("A8", 0x21, "07", 5, 0, 16, 1),
        Group("A8", 0x22, "1D01", 4, 0, 7, 1),
        Group("A8", 0x22, "1D02", 4, 0, 7, 1),
        Group("A8", 0x22, "1D03", 4, 0, 4, 1),
        Group("A8", 0x22, "1D04", 4, 0, 16, 1),
        Group("BA", 0x21, "E2", 32, 0, 43, 1),
        Group("BA", 0x22, "F186", 16, 1, 27, 1)
    )

    // Parsed service payloads only, after stripping transport framing.
    fun match(ecu: String, request: ByteArray, response: ByteArray): Group? {
        if (request.size !in 2..3 || response.isEmpty()) return null
        val service = request[0].toInt() and 255
        if ((response[0].toInt() and 255) != service + 0x40) return null
        if (response.size <= request.size) return null
        for (i in 1 until request.size) if (request[i] != response[i]) return null
        val id = request.drop(1).joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }
        return catalog.singleOrNull {
            it.ecu.equals(ecu, true) && it.service == service &&
                it.identifier.equals(id, true) && it.bytes == response.size - request.size
        }
    }

    data class Block(val ecu: String, val name: String, val note: String) {
        val entries = catalog.filter { it.ecu == ecu }
        val groups = entries.size
        val samples = entries.sumOf { it.first + it.second }
        fun summary() = "$name · групп $groups · ответов $samples\n$note\n" +
            entries.joinToString("\n") { it.line() }
    }

    val blocks = listOf(
        Block("A8", "MR · A8 · двигатель", "На экране были модель 501, неделя и год выпуска, текущий и максимальный момент. Пересчёт момента пока не проверен."),
        Block("A4", "BS · A4 · тормоза", "Для задних колёс было показано по 1 км/ч. Две группы совпали по данным. Привязка к оси не установлена."),
        Block("15", "INS · 15 · приборы", "Один ответ. Повторный опрос не наблюдался."),
        Block("89", "GS · 89 · коробка", "Три группы повторного опроса помимо идентификации. Единицы не установлены."),
        Block("91", "Подвеска · 91", "В одной группе изменился второй байт. Назначение сигнала и точное имя ЭБУ требуют проверки."),
        Block("3D", "FM · 3D · передний модуль", "Повторялся идентификационный ответ. Отдельные показания не выделены."),
        Block("02", "FR · 02 · управление движением", "Одна повторяющаяся группа без изменения данных."),
        Block("BA", "GM · BA · базовый модуль", "Вторая группа повторилась 43 раза без изменений. Назначение полей не подтверждено."),
        Block("40", "EAPU · 40 · подготовка воздуха", "Две стабильные группы. Давление по ним пока не определено.")
    )

    fun search(query: String): List<String> {
        val terms = query.trim().split(Regex("\\s+"))
        return blocks.filter { block ->
            block.entries.any { group ->
                val row = "Mercedes-Benz Actros MP3 2013 ${block.name} ${block.note} ${group.line()}"
                terms.all { row.contains(it, ignoreCase = true) }
            }
        }.map { it.summary() }
    }
}
