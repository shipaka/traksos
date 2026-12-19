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

    data class Series(
        val key: String, val vehicle: Int, val count: Int,
        val startFrame: Int, val endFrame: Int,
        val intervalMs: Int, val replyMs: Int,
        val changes: String = "", val allFF: Boolean = false
    ) {
        fun line(): String {
            val state = when {
                allFF -> "только FF, значение не определено"
                changes.isNotEmpty() -> "изменение · $changes"
                else -> "без изменений"
            }
            return "Машина $vehicle · $count отв. · $state\n" +
                "Кадры запросов $startFrame–$endFrame · интервал $intervalMs мс · ответ $replyMs мс"
        }
    }

    // Medians of request-start intervals and request-to-last-response durations.
    // Order and physical units are not inferred from byte changes.
    val series = listOf(
        Series("A8 21 03", 1, 2, 54674, 54756, 289, 235),
        Series("A4 21 03", 1, 10, 65316, 77056, 662, 195),
        Series("A4 22 1D02", 1, 13, 77312, 78590, 196, 163),
        Series("A4 22 1D04", 1, 49, 78736, 84086, 187, 162),
        Series("A8 21 03", 2, 19, 14908, 35084, 288, 243),
        Series("A8 21 07", 2, 16, 35278, 37708, 237, 211),
        Series("A8 22 1D01", 2, 7, 37902, 38876, 244, 211),
        Series("A8 22 1D02", 2, 7, 39068, 40006, 219, 195),
        Series("A8 22 1D03", 2, 4, 40184, 40658, 223, 195),
        Series("A8 22 1D04", 2, 16, 40850, 42918, 219, 195),
        Series("A4 21 03", 2, 9, 48132, 54616, 669, 195),
        Series("A4 22 1D02", 2, 6, 54748, 55298, 193, 155),
        Series("A4 22 1D04", 2, 19, 55478, 58002, 184, 147),
        Series("A4 22 1D06", 2, 18, 58180, 60628, 188, 163, allFF = true),
        Series("A4 22 1D08", 2, 7, 60812, 61666, 180, 162, allFF = true),
        Series("A4 22 1D0A", 2, 21, 61844, 64446, 187, 147, allFF = true),
        Series("89 21 03", 2, 5, 75610, 80162, 698, 227),
        Series("89 22 1D01", 2, 6, 80488, 81070, 176, 146),
        Series("89 22 1D02", 2, 4, 81216, 81564, 188, 162),
        Series("89 22 1D03", 2, 13, 81728, 83012, 173, 146),
        Series("91 22 1D01", 2, 4, 110486, 110862, 180, 162, changes = "байт 2, C8 → EC, затем ещё два EC"),
        Series("91 22 1E04", 2, 19, 111018, 112798, 162, 146),
        Series("02 21 03", 2, 6, 133226, 140544, 642, 195),
        Series("BA 21 E2", 2, 43, 153278, 157142, 206, 152)
    )

    private fun Group.key() = "$ecu ${service.toString(16)} $identifier"

    private fun Group.observation() = when (key()) {
        "A8 21 03" -> "Байты 4–5 в обеих записях дают 501 при чтении младшим байтом вперёд. Совпадает с моделью двигателя в журнале второй машины. Гипотеза, не показание датчика."
        "A4 22 1D02", "A4 22 1D04" -> "Различие между машинами. На второй машине обе группы совпадают. Назначить левое и правое колесо по ним нельзя."
        "91 22 1D01" -> "Второй байт сменился между запросами 110486 и 110618. Единица и назначение неизвестны."
        else -> ""
    }

    fun details(query: String): List<String> {
        val terms = query.trim().split(Regex("\\s+"))
        return blocks.flatMap { block ->
            block.entries.filterNot { it.reference }.mapNotNull { group ->
                val history = series.filter { it.key == group.key() }
                val header = "${block.name} · ${group.key().substringAfter(' ')} · ${group.bytes} Б"
                val note = group.observation()
                val matches = history.any { entry ->
                    val text = "Mercedes-Benz Actros MP3 2013 $header $note ${entry.line()}"
                    terms.all { text.contains(it, ignoreCase = true) }
                }
                if (!matches) null else (listOf(header) + history.map { it.line() } + note)
                    .filter { it.isNotBlank() }.joinToString("\n")
            }
        }
    }
}
