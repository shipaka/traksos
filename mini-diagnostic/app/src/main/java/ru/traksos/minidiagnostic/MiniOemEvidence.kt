package ru.traksos.minidiagnostic

import java.util.Locale

// Offline reference. TXD is vendor notation, not a byte stream for a CDP+.
// Header layout: https://www.scangauge.com/wp-content/uploads/dlm_uploads/2016/09/XGaugeCoding.pdf
// Expected OBD response pairs: ISO 15765-4 §6. Mixed PF: ISO 15765-2, priority: ISO 11992-4:2023 §15.6.
// https://can-isotp.readthedocs.io/en/latest/isotp/addressing.html
// https://www.scribd.com/document/578196616/p365-kwp-13
internal object MiniOemEvidence {
    data class Profile(val title: String, val format: String, val note: String, val ref: String, val url: String)

    data class Row(
        val group: String, val name: String, val tx: String = "", val rx: String = "",
        val header: String = "", val hint: String = "", val sa: Int = -1, val unit: Int = -1
    ) {
        val profile get() = profiles.getValue(group)
        val label get() = when {
            sa >= 0 -> "SA $sa · 0x" + hex(sa)
            unit >= 0 -> "FU 0x" + hex(unit)
            tx.isEmpty() -> header
            else -> (if (header.isEmpty()) "" else "$header  /  ") + bytes(tx) + " → " + bytes(rx)
        }
    }

    private fun hex(value: Int) = MiniKwpServices.hex(value)
    private fun bytes(value: String) = value.chunked(2).joinToString(" ")
    private val spaces = Regex("\\s+")
    private val digits = Regex("[0-9A-F]+")
    private val saQuery = Regex("SA\\s*(0X[0-9A-F]{1,2}|[0-9]{1,3})")
    private val fuQuery = Regex("FU\\s*(?:0X)?([0-9A-F]{2})")

    // Look up the source of a received classic J1939 DM1/DM2 only. Do not infer the brand.
    fun byDmId(id: Long): List<Row> {
        if (id !in 0L..0x1FFFFFFFL || ((id ushr 8) and 0x3FFFFL) !in 0xFECAL..0xFECBL) return emptyList()
        return rows.filter { it.sa == (id and 255L).toInt() }
    }

    fun search(query: String, group: String = ""): List<Row> {
        val q = query.trim().uppercase(Locale.ROOT)
        val options = if (group.isEmpty()) rows else rows.filter { it.group == group }
        if (q.isEmpty()) return options
        saQuery.matchEntire(q)?.let { m ->
            val n = m.groupValues[1]
            val id = if (n.startsWith("0X")) n.substring(2).toInt(16) else n.toInt()
            return options.filter { it.sa == id }
        }
        fuQuery.matchEntire(q)?.let { m -> return options.filter { it.unit == m.groupValues[1].toInt(16) } }
        val compact = q.replace(spaces, "").removePrefix("0X")
        if (compact.length == 8 && compact.substring(2, 6) in setOf("FECA", "FECB") && digits.matches(compact)) {
            return byDmId(compact.toLong(16)).filter { group.isEmpty() || it.group == group }
        }
        val terms = q.split(spaces)
        val hexOnly = compact.length >= 3 && digits.matches(compact)
        return options.filter { r ->
            val p = r.profile
            val blob = listOf(p.title, p.format, r.name, r.hint, r.label, r.tx, r.rx, r.header + r.tx)
                .joinToString(" ").uppercase(Locale.ROOT)
            terms.all { it in blob } || hexOnly && (compact in (r.header + r.tx) || compact in r.rx)
        }
    }

    fun unitLabel(unit: Int): String {
        val title = rows.firstOrNull { it.unit >= 0 && it.unit == unit }?.name ?: "без расшифровки"
        return "FU " + hex(unit) + " · " + title
    }

    data class Fault(val code: String, val flags: Int) {
        val state get() = listOf("предварительная, отсутствует", "подтверждена, отсутствует",
            "предварительная, присутствует", "подтверждена, присутствует")[(flags ushr 5) and 3]
        val detail get() = when (flags and 15) {
            0 -> "без уточнения"
            1 -> "выше максимума"
            2 -> "ниже минимума"
            3 -> "низкое питание датчика"
            4 -> "нет сигнала"
            8 -> "недостоверный сигнал"
            9 -> "выше порога"
            10 -> "ниже порога"
            12 -> "высокое питание датчика"
            else -> "симптом не распознан"
        }
        val lampConfigured get() = (flags and 0x80) != 0
        val origin get() = "KWP2000 · EDC7 S365 · 18/58 · 0x" + hex(flags)
    }

    enum class Result { HEADER, SESSION, FAULTS, PENDING, REFUSED, INVALID }
    data class Review(val result: Result, val text: String, val faults: List<Fault> = emptyList())

    // Input: a single reassembled application payload for the explicitly selected method.
    // Header matches do not authenticate the ECU or validate a manufacturer-specific scaling.
    fun review(row: Row, payload: String): Review {
        val bad = Review(Result.INVALID, "Формат, длина или номер ответа не совпали")
        if (row.tx.isEmpty() || row !in rows || payload.length > 12288) return bad
        val s = payload.trim().uppercase(Locale.ROOT).replace(spaces, "")
        if (s.length !in 2..8190 || s.length % 2 != 0 || !digits.matches(s)) return bad
        if (s.startsWith("7F")) {
            if (s.length != 6 || s.substring(2, 4) != row.tx.take(2)) return bad
            val nrc = s.takeLast(2)
            return if (nrc == "78") Review(Result.PENDING, "Ответ ещё формируется")
                else Review(Result.REFUSED, "Отказ ЭБУ · NRC $nrc")
        }
        if (!s.startsWith(row.rx)) return bad
        val data = s.drop(row.rx.length)
        if (row.group == "kd") {
            if (data.length < 2) return bad
            val count = data.take(2).toInt(16)
            if (data.length != 2 + count * 6) return bad
            val faults = data.drop(2).chunked(6).map { record ->
                val code = record.take(4)
                if (code.any { it !in '0'..'9' } || code !in "0001".."3999") return bad
                Fault("P$code", record.takeLast(2).toInt(16))
            }
            return Review(Result.FAULTS, "Кодов в ответе группы " + row.tx.takeLast(4) + " · " + count, faults)
        }
        if (row.group == "kw") {
            when (row.tx) {
                "1081", "3E01" -> return if (data.isEmpty()) Review(Result.SESSION, "Ответ совпал") else bad
                "1A8A" -> if (data.length != 16) return bad
                "1A8B" -> if (data.length != 144) return bad
                "1A8C" -> if (data.length != 12) return bad
                "1A99", "1A9A" -> {
                    if (data.length != 6 || data.any { it !in '0'..'9' }) return bad
                    val month = data.substring(2, 4).toInt()
                    val day = data.take(2).toInt()
                    if (month !in 1..12 || day !in 1..intArrayOf(31,29,31,30,31,30,31,31,30,31,30,31)[month-1]) return bad
                }
            }
        }
        if (data.isEmpty()) return bad
        return Review(Result.HEADER, "Совпал префикс · данных " + data.length / 2 + " байт. Значение не проверялось.")
    }

    val profiles = mapOf(
        "tt" to Profile("Прицеп · адресация", "ISO 11992-4:2023 · UDS", "На линии автопоезда используется смешанная адресация CAN 29 бит. Отдельно проверяют источник SA, назначение TA и расширение адреса AE. Применимость проверяют по шлюзу и версии системы.", "ISO 11992-4:2023 · табл. 4, §15.6–15.9", "https://previewnorm.com/iso/ISO%2011992-4-2023%20PDF.pdf#page=14"),
        "fu" to Profile("Прицеп · узел ошибки", "ISO 11992-4:2023 · DTC", "Поле DTCFunctionalUnit в записи с тяжестью ошибки обозначает функцию. Это поле не определяет адрес ЭБУ, номер детали или изготовителя.", "ISO 11992-4:2023 · табл. 5–6", "https://previewnorm.com/iso/ISO%2011992-4-2023%20PDF.pdf#page=14"),
        "kw" to Profile("Bosch EDC7 · S365 v1.4", "KWP2000 · сеанс и идентификация", "Для версии Y281 S365. Однопроводная K-Line с быстрой инициализацией либо CAN 250/500 кбит/с без пробуждения K-Line. Адрес, контакты и исполнение сверяют отдельно.", "Bosch EDC7 · S365 v1.4 · гл. 5 и 13", "https://www.scribd.com/document/578195997/p365-kwp-05"),
        "kd" to Profile("Bosch EDC7 · память ошибок", "KWP2000 · S365 v1.4", "В ответе 58 сначала идёт число ошибок. Для каждой ошибки идут два байта кода BCD и байт статуса. Нулевое количество допустимо только в полном ответе.", "Bosch EDC7 · S365 v1.4 · гл. 10", "https://www.scribd.com/document/578196578/p365-kwp-10"),
        "g9" to Profile("Mercedes-Benz Sprinter · 3.0 · 2011–2018", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Mercedes-Benz Sprinter · 3.0 · 2011–2018", "https://www.scangauge.com/x-gauge-commands/mercedes-sprinter-w-3-0l-diesel/"),
        "g4" to Profile("Mercedes-Benz Sprinter · 2.1 · с 2014", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Mercedes-Benz Sprinter · 2.1 · с 2014", "https://www.scangauge.com/x-gauge-commands/2014-mercedes-sprinter-2-1l-diesel/"),
        "g1" to Profile("Mercedes-Benz Sprinter · 3.0 · с 2019", "ScanGauge · 58F1 / 5AF1", "Первые 4 знака — метка TXD в таблице прибора. Полный CAN ID и физический маршрут не подтверждены.", "ScanGauge · Mercedes-Benz Sprinter · 3.0 · с 2019", "https://www.scangauge.com/x-gauge-commands/2019-mercedes-sprinter-3-0l-diesel/"),
        "g6" to Profile("Ford · 7.3 Diesel", "J1850 PWM · C4 10 F1", "В заголовке PWM указаны приоритет, получатель 10 и тестер F1. Заголовок ответа по X-Gauge C4 11 xx. Формат CDP+ отдельно не установлен.", "ScanGauge · Ford · 7.3 Diesel", "https://www.scangauge.com/x-gauge-commands/7-3l-diesel/"),
        "g7" to Profile("Ford · 6.0 Diesel", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Ford · 6.0 Diesel", "https://www.scangauge.com/x-gauge-commands/6-0l-diesel/"),
        "g8" to Profile("Ford · 6.4 Diesel", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Ford · 6.4 Diesel", "https://www.scangauge.com/x-gauge-commands/6-4l-diesel/"),
        "g2" to Profile("Ford · 6.7 Diesel", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Ford · 6.7 Diesel", "https://www.scangauge.com/x-gauge-commands/6-7l-diesel/"),
        "g12" to Profile("RAM · Cummins 6.7 · 2007–2009", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · RAM · Cummins 6.7 · 2007–2009", "https://www.scangauge.com/x-gauge-commands/2007-2009-dodge-ram-with-6-7-cummins-diesel/"),
        "g11" to Profile("RAM · Cummins 6.7 · 2010–2012", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · RAM · Cummins 6.7 · 2010–2012", "https://www.scangauge.com/x-gauge-commands/2010-2012-dodge-ram-with-6-7-cummins-diesel/"),
        "g0" to Profile("RAM · Cummins 6.7 · 2013–2024", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · RAM · Cummins 6.7 · 2013–2024", "https://www.scangauge.com/x-gauge-commands/2013-2019-dodge-ram-with-6-7-cummins-diesel/"),
        "g10" to Profile("GM · Duramax LB7 / LLY", "ScanGauge · 6C 10 / 6C 18", "Трёхбайтовый заголовок с тестером F1. Конечный 01 оставлен как в TXD. Один заголовок 6C не определяет физическую линию.", "ScanGauge · GM · Duramax LB7 / LLY", "https://www.scangauge.com/x-gauge-commands/lb7-lly-duramax/"),
        "g5" to Profile("GM · Duramax LML", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · GM · Duramax LML", "https://www.scangauge.com/x-gauge-commands/lml-duramax/"),
        "g3" to Profile("GM · Duramax L5P", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · GM · Duramax L5P", "https://www.scangauge.com/x-gauge-commands/l5p-duramax/"),
        "g13" to Profile("Nissan Titan · Diesel · 2016–2019", "CAN 11 бит · ScanGauge", "Заголовок TX и запрос взяты из таблицы X-Gauge. Ожидаемая пара CAN приведена по ISO 15765-4. Совпадение заголовка ответа не подтверждает значение сигнала.", "ScanGauge · Nissan Titan · Diesel · 2016–2019", "https://www.scangauge.com/x-gauge-commands/2016-nissan-titan/"),
        "nav" to Profile("International · Navistar", "J1939 · адрес источника", "Зависит от архитектуры шасси. Сверьте код комплектации. Для частных сетей доступ через диагностическую колодку не установлен.", "Navistar IK0800351 · с. 2–5", "https://static.nhtsa.gov/odi/tsbs/2018/MC-10136691-9999.pdf"),
        "dt" to Profile("DTNA · Freightliner", "J1939 · адрес источника", "Справочная роль в сети DTNA. Выбор зависит от комплектации. SA из сообщения об ошибке не задаёт маршрут диагностического запроса.", "DTNA SS1033423 · с. 2", "https://static.nhtsa.gov/odi/tsbs/2018/MC-10145133-9999.pdf"),
    )

    val rows = listOf(
        // Прицеп · адресация
        Row("tt", "Удалённые адреса тормозов и ходовой части", tx = "22F001", rx = "62F001", hint = "Идентификатор данных DID. Конкретный адрес и марку блока определяют отдельно."),
        Row("tt", "Удалённые адреса прочих систем прицепа", tx = "22F002", rx = "62F002", hint = "Идентификатор данных DID. Конкретный адрес и марку блока определяют отдельно."),
        Row("tt", "Список поддерживаемых идентификаторов", tx = "22F00F", rx = "62F00F", hint = "Идентификатор данных DID. Конкретный адрес и марку блока определяют отдельно."),
        Row("tt", "Физическая адресация шлюза", header = "1CCE TA SA", hint = "На сети TTN приоритет 7 и PF CE. Первым байтом данных идёт AE, затем PCI. Локальная сеть после шлюза может отличаться."),
        Row("tt", "Функциональная адресация", header = "1CCD TA SA", hint = "Вариант для поддерживающих его систем. Приоритет 7 и PF CD. AE перед PCI. Поддержка группового запроса зависит от реализации."),
        // Прицеп · узел ошибки
        Row("fu", "Телематика и навигация", unit = 0),
        Row("fu", "Тормоза, общий узел", unit = 1),
        Row("fu", "ABS", unit = 2),
        Row("fu", "EBS", unit = 3),
        Row("fu", "Стабилизация", unit = 4),
        Row("fu", "Замедлитель", unit = 5),
        Row("fu", "Шины", unit = 6),
        Row("fu", "Подвеска", unit = 7),
        Row("fu", "Ось", unit = 8),
        Row("fu", "Подъёмная ось", unit = 9),
        Row("fu", "Управляемая ось", unit = 10),
        Row("fu", "Кузовное оборудование", unit = 11),
        Row("fu", "Освещение", unit = 12),
        Row("fu", "Отбор мощности", unit = 13),
        Row("fu", "Помощь при движении назад", unit = 14),
        Row("fu", "Охрана", unit = 15),
        Row("fu", "Погрузочная платформа", unit = 16),
        Row("fu", "Управление температурой", unit = 17),
        Row("fu", "Регистратор температуры", unit = 18),
        Row("fu", "Вспомогательный источник питания", unit = 19),
        Row("fu", "Локальная связь машины", unit = 20),
        Row("fu", "Бортовая диагностика и регистратор", unit = 21),
        Row("fu", "Питание от тягача", unit = 22),
        Row("fu", "Аккумулятор прицепа", unit = 23),
        Row("fu", "Сцепное устройство", unit = 24),
        Row("fu", "Связь тягача с прицепом", unit = 25),
        Row("fu", "Функция изготовителя", unit = 255),
        // Bosch EDC7 · S365 v1.4
        Row("kw", "Стандартный режим после инициализации", tx = "1081", rx = "5081", hint = "Уже активен после успешной инициализации. Повторный запуск не нужен. Показан вариант без изменения скорости."),
        Row("kw", "Поддержание сеанса с подтверждением", tx = "3E01", rx = "7E", hint = "Вариант с явным запросом ответа. Это не физическое пробуждение линии."),
        Row("kw", "Сводная таблица идентификации", tx = "1A80", rx = "5A80", hint = "Состав зависит от исполнения. В ответе сверяется номер опции."),
        Row("kw", "Описание форматов таблицы", tx = "1A81", rx = "5A81", hint = "Таблица описателей. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 0", tx = "1A86", rx = "5A86", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Версия ПО изготовителя машины", tx = "1A87", rx = "5A87", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 1", tx = "1A89", rx = "5A89", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Метка PA и контрольная сумма", tx = "1A8A", rx = "5A8A", hint = "8 байт. В ответе сверяется номер опции."),
        Row("kw", "Текст PA", tx = "1A8B", rx = "5A8B", hint = "72 байта ASCII. В ответе сверяется номер опции."),
        Row("kw", "Состояние при загрузке", tx = "1A8C", rx = "5A8C", hint = "6 байт. В ответе сверяется номер опции."),
        Row("kw", "Набор данных EPROM", tx = "1A8E", rx = "5A8E", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Заводские данные", tx = "1A8F", rx = "5A8F", hint = "Составной пакет. В ответе сверяется номер опции."),
        Row("kw", "VIN машины", tx = "1A90", rx = "5A90", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Номер аппаратной части изготовителя машины", tx = "1A91", rx = "5A91", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Номер аппаратной части поставщика", tx = "1A92", rx = "5A92", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Версия аппаратной части поставщика", tx = "1A93", rx = "5A93", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Номер ПО поставщика", tx = "1A94", rx = "5A94", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Версия ПО поставщика", tx = "1A95", rx = "5A95", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Экологический норматив или одобрение типа", tx = "1A96", rx = "5A96", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Имя системы или тип двигателя", tx = "1A97", rx = "5A97", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Мастерская либо номер диагностического прибора", tx = "1A98", rx = "5A98", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Дата программирования", tx = "1A99", rx = "5A99", hint = "BCD · ДД ММ ГГ. В ответе сверяется номер опции."),
        Row("kw", "Дата испытания двигателя", tx = "1A9A", rx = "5A9A", hint = "BCD · ДД ММ ГГ. В ответе сверяется номер опции."),
        Row("kw", "Идентификатор набора данных", tx = "1A9B", rx = "5A9B", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 2", tx = "1A9C", rx = "5A9C", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 3", tx = "1A9D", rx = "5A9D", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 4", tx = "1A9E", rx = "5A9E", hint = "ASCII. В ответе сверяется номер опции."),
        Row("kw", "Строка заказчика 5", tx = "1A9F", rx = "5A9F", hint = "ASCII. В ответе сверяется номер опции."),
        // Bosch EDC7 · память ошибок
        Row("kd", "Все сохранённые коды силового агрегата", tx = "1800FF00", rx = "58", hint = "Группа FF00 охватывает все группы, на этой версии хранятся только P-коды."),
        Row("kd", "Выбор группы силового агрегата", tx = "18000000", rx = "58", hint = "Отдельный вариант с выбором группы 0000."),
        // Mercedes-Benz Sprinter · 3.0 · 2011–2018
        Row("g9", "Температура моторного масла", tx = "2220AC", rx = "6220AC", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Загрузка DPF", tx = "222087", rx = "622087", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Температура масла КПП · Момент двигателя · Обороты входного вала КПП · Обороты выходного вала КПП", tx = "2190", rx = "6190", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g9", "Статус регенерации", tx = "2220A5", rx = "6220A5", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Перепад давления DPF · Температура до DPF · Давление наддува · Противодавление выпуска · Давление в рампе", tx = "2220C4", rx = "6220C4", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Температура до турбины", tx = "222083", rx = "622083", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Температура до окислительного катализатора", tx = "2220D7", rx = "6220D7", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Включённая передача · Отношение текущего момента к максимальному", tx = "22202B", rx = "62202B", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Входной момент КПП", tx = "2220FE", rx = "6220FE", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Уровень топлива", tx = "2220EE", rx = "6220EE", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g9", "Температура наддувочного воздуха", tx = "2220A6", rx = "6220A6", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // Mercedes-Benz Sprinter · 2.1 · с 2014
        Row("g4", "Температура моторного масла", tx = "228032", rx = "628032", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура масла КПП · Включённая передача · Обороты входного вала КПП", tx = "2190", rx = "6190", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g4", "Температура до катализатора", tx = "222961", rx = "622961", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура до DPF", tx = "228020", rx = "628020", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура до SCR", tx = "222984", rx = "622984", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура до турбины", tx = "228E2C", rx = "628E2C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Заполнение DPF", tx = "220444", rx = "620444", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Счётчик регенераций DPF", tx = "222529", rx = "622529", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Перепад давления DPF", tx = "228018", rx = "628018", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Противодавление выпуска", tx = "228000", rx = "628000", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Давление в рампе", tx = "228070", rx = "628070", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Уровень топлива", tx = "221414", rx = "621414", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Скважность сигнала насоса топлива", tx = "222BB8", rx = "622BB8", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура топлива", tx = "228060", rx = "628060", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Наружная температура", tx = "228028", rx = "628028", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Атмосферное давление", tx = "22AC2E", rx = "62AC2E", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Температура наддувочного воздуха", tx = "228030", rx = "628030", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Давление наддува", tx = "228010", rx = "628010", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Клапан обхода охладителя EGR", tx = "228422", rx = "628422", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g4", "Текущий момент двигателя", tx = "22A482", rx = "62A482", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // Mercedes-Benz Sprinter · 3.0 · с 2019
        Row("g1", "Проскальзывание гидротрансформатора · Температура масла КПП · Включённая передача", tx = "220290", rx = "620290", header = "5AF1"),
        Row("g1", "Температура до турбины", tx = "228E2C", rx = "628E2C", header = "58F1"),
        Row("g1", "Температура до SCR", tx = "222984", rx = "622984", header = "58F1"),
        Row("g1", "Температура до DPF", tx = "228020", rx = "628020", header = "58F1"),
        Row("g1", "Атмосферное давление", tx = "22AC2E", rx = "62AC2E", header = "58F1"),
        Row("g1", "Уровень топлива", tx = "221414", rx = "621414", header = "58F1"),
        Row("g1", "Температура моторного масла", tx = "228032", rx = "628032", header = "58F1"),
        Row("g1", "Температура наддувочного воздуха", tx = "228030", rx = "628030", header = "58F1"),
        Row("g1", "Абсолютное давление наддува", tx = "228010", rx = "628010", header = "58F1"),
        Row("g1", "Скважность сигнала насоса топлива", tx = "222BB8", rx = "622BB8", header = "58F1"),
        Row("g1", "Давление топлива", tx = "228070", rx = "628070", header = "58F1"),
        Row("g1", "Температура топлива", tx = "228060", rx = "628060", header = "58F1"),
        Row("g1", "Наружная температура", tx = "228028", rx = "628028", header = "58F1"),
        Row("g1", "Противодавление выпуска", tx = "228000", rx = "628000", header = "58F1"),
        // Ford · 7.3 Diesel
        Row("g6", "Давление наддува", tx = "221440", rx = "621440", header = "C410F1"),
        Row("g6", "Температура воздуха в коллекторе", tx = "2216E0", rx = "6216E0", header = "C410F1"),
        Row("g6", "Скважность регулятора IPR", tx = "221434", rx = "621434", header = "C410F1"),
        Row("g6", "Заданный объём подачи", tx = "221411", rx = "621411", header = "C410F1"),
        Row("g6", "Противодавление выпуска", tx = "221445", rx = "621445", header = "C410F1"),
        Row("g6", "Заданная масса топлива", tx = "221412", rx = "621412", header = "C410F1"),
        Row("g6", "Длительность импульса впрыска", tx = "221410", rx = "621410", header = "C410F1"),
        Row("g6", "Температура масла КПП", tx = "221674", rx = "621674", header = "C410F1"),
        Row("g6", "Управляющее давление впрыска ICP", tx = "221446", rx = "621446", header = "C410F1"),
        Row("g6", "Температура моторного масла", tx = "221310", rx = "621310", header = "C410F1"),
        // Ford · 6.0 Diesel
        Row("g7", "Температура масла КПП", tx = "221674", rx = "621674", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g7", "Температура моторного масла", tx = "221310", rx = "621310", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Управляющее давление впрыска ICP", tx = "221446", rx = "621446", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Напряжение ICP", tx = "2216AD", rx = "6216AD", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Силовое питание FICM", tx = "2209D0", rx = "6209D0", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Питание логики FICM", tx = "2209CF", rx = "6209CF", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Синхронизация сигналов распредвала и коленвала FICM", tx = "2209CD", rx = "6209CD", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Скважность регулятора IPR", tx = "221434", rx = "621434", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Температура впуска 1", tx = "221123", rx = "621123", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Скважность управления геометрией VGT", tx = "22096D", rx = "62096D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Температура впуска 2", tx = "2216A8", rx = "6216A8", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Температура воздуха в коллекторе", tx = "2216E0", rx = "6216E0", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Обороты вентилятора", tx = "22099F", rx = "62099F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Сигнал заслонки EGR, с 2005 года", tx = "22096C", rx = "62096C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Передача", tx = "2211B3", rx = "6211B3", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g7", "Опорное напряжение VREF", tx = "221155", rx = "621155", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Заданное положение EGR", tx = "2209D2", rx = "6209D2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Противодавление выпуска, с 2005 года", tx = "221445", rx = "621445", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Измеренное положение EGR", tx = "2209FE", rx = "6209FE", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Заданная масса топлива", tx = "221412", rx = "621412", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Заданный объём подачи", tx = "221411", rx = "621411", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Уровень топлива", tx = "2216C1", rx = "6216C1", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g7", "Давление наддува", tx = "221440", rx = "621440", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // Ford · 6.4 Diesel
        Row("g8", "Температура масла КПП", tx = "221674", rx = "621674", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g8", "Температура моторного масла", tx = "221310", rx = "621310", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура EGR A", tx = "22115F", rx = "62115F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура EGR B", tx = "221161", rx = "621161", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура до катализатора", tx = "220991", rx = "620991", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура после катализатора", tx = "220992", rx = "620992", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура после DPF", tx = "221171", rx = "621171", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Скважность управления геометрией VGT", tx = "22096D", rx = "62096D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Температура впуска 2", tx = "2216A8", rx = "6216A8", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Обороты вентилятора", tx = "22099F", rx = "62099F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Сигнал заслонки EGR", tx = "22096C", rx = "62096C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Передача", tx = "2211B3", rx = "6211B3", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g8", "Заданное положение EGR", tx = "2209D2", rx = "6209D2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Противодавление выпуска", tx = "221445", rx = "621445", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Заданная масса топлива", tx = "221412", rx = "621412", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Уровень топлива", tx = "2216C1", rx = "6216C1", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g8", "Давление наддува", tx = "221440", rx = "621440", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // Ford · 6.7 Diesel
        Row("g2", "Температура масла КПП", tx = "221E1C", rx = "621E1C", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g2", "Скважность регулятора подачи топлива", tx = "2203C2", rx = "6203C2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Скважность регулятора давления топлива", tx = "2203C3", rx = "6203C3", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Задание вентилятора", tx = "2203B9", rx = "6203B9", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Скважность управления генератором", tx = "220378", rx = "620378", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Частота сигнала расходомера", tx = "22033D", rx = "62033D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Температура моторного масла", tx = "22F45C", rx = "62F45C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Остаток ресурса масла", tx = "22054B", rx = "62054B", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Температура EGR", tx = "22F46B", rx = "62F46B", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Температура выхлопа 1 · Температура выхлопа 2 · Температура выхлопа 3 · Температура выхлопа 4", tx = "22F478", rx = "62F478", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Уровень топлива", tx = "22F42F", rx = "62F42F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Статус регенерации DPF", tx = "22F48B", rx = "62F48B", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Сажа в DPF, расчётная загрузка", tx = "22042C", rx = "62042C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Сажа в DPF, с 2017 года", tx = "220579", rx = "620579", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g2", "Наружная температура", tx = "22F446", rx = "62F446", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // RAM · Cummins 6.7 · 2007–2009
        Row("g12", "Температура масла КПП", tx = "2196", rx = "6196", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g12", "Температура в поддоне АКПП", tx = "21D2", rx = "61D2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g12", "Масса сажи", tx = "216C", rx = "616C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g12", "Регенерация DPF · Температура выхлопа 1 · Температура выхлопа 2", tx = "2144", rx = "6144", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // RAM · Cummins 6.7 · 2010–2012
        Row("g11", "Температура в поддоне АКПП · Температура гидротрансформатора · Обороты выходного вала КПП", tx = "2147", rx = "6147", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Температура выхлопа 1 · Температура выхлопа 2 · Температура выхлопа 3 · Температура выхлопа 4 · Перепад давления DPF", tx = "211F", rx = "611F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Расчётное время удаления сажи · Масса сажи по перепаду давления", tx = "213E", rx = "613E", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Давление контура высокого давления кондиционера", tx = "21AB", rx = "61AB", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Накопление NOx по расходу топлива · Активная регенерация · Разрешение регенерации · Время от начала регенерации", tx = "2155", rx = "6155", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Уровень топлива", tx = "21C1", rx = "61C1", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Оценка наддува · Давление наддува · Температура наддува · Давление в картере", tx = "2193", rx = "6193", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Давление магистрали · Скважность регулятора давления магистрали", tx = "213A", rx = "613A", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Датчик давления топлива", tx = "2199", rx = "6199", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Температура после интеркулера · Положение воздушной заслонки EGR", tx = "213F", rx = "613F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Обороты вентилятора", tx = "21B3", rx = "61B3", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Проскальзывание гидротрансформатора", tx = "2291C0", rx = "6291C0", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Обороты турбины · Температура до компрессора VGT · Температура после компрессора VGT · Расчётный поток VGT", tx = "2157", rx = "6157", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g11", "Поток EGR · Температура в сужении EGR · Заданная позиция EGR", tx = "2175", rx = "6175", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // RAM · Cummins 6.7 · 2013–2024
        Row("g0", "Состояние DPF", tx = "228100", rx = "628100", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура до DOC", tx = "2281F9", rx = "6281F9", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура после DOC", tx = "228107", rx = "628107", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура после DPF", tx = "22810D", rx = "62810D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура внутри SCR", tx = "22810F", rx = "62810F", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура после SCR", tx = "228145", rx = "628145", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Давление в рампе", tx = "2281AE", rx = "6281AE", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура масла КПП", tx = "229110", rx = "629110", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура масла КПП, второй вариант", tx = "228102", rx = "628102", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g0", "Температура гидротрансформатора", tx = "228189", rx = "628189", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура в поддоне АКПП", tx = "2281A3", rx = "6281A3", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Проскальзывание гидротрансформатора", tx = "2291C0", rx = "6291C0", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Проскальзывание гидротрансформатора, второй вариант", tx = "228120", rx = "628120", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g0", "Давление наддува", tx = "22811C", rx = "62811C", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Время после активной регенерации", tx = "228122", rx = "628122", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Уровень DEF", tx = "22810A", rx = "62810A", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура DEF", tx = "228108", rx = "628108", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Качество DEF", tx = "22A1E2", rx = "62A1E2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Расход DEF при дозировании", tx = "22A1E0", rx = "62A1E0", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "NOx на входе", tx = "22A118", rx = "62A118", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "NOx на выходе", tx = "22A152", rx = "62A152", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура до компрессора", tx = "2281CD", rx = "6281CD", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура после интеркулера", tx = "2281CF", rx = "6281CF", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Обороты турбины", tx = "22818D", rx = "62818D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Положение клапана EGR", tx = "228157", rx = "628157", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Температура EGR", tx = "22815D", rx = "62815D", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Давление после DPF", tx = "228142", rx = "628142", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g0", "Средний уровень топлива", tx = "228126", rx = "628126", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // GM · Duramax LB7 / LLY
        Row("g10", "Температура масла КПП", tx = "22194001", rx = "621940", header = "6C18F1"),
        Row("g10", "Давление масла", tx = "22147001", rx = "621470", header = "6C10F1"),
        Row("g10", "Заданное давление топлива", tx = "22163D01", rx = "62163D", header = "6C10F1"),
        Row("g10", "Фактическое давление топлива", tx = "22163E01", rx = "62163E", header = "6C10F1"),
        Row("g10", "Заданное положение лопаток", tx = "22154001", rx = "621540", header = "6C10F1"),
        Row("g10", "Фактическое положение лопаток", tx = "22154301", rx = "621543", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 1", tx = "22119301", rx = "621193", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 2", tx = "22119401", rx = "621194", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 3", tx = "22119501", rx = "621195", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 4", tx = "22119601", rx = "621196", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 5", tx = "22119701", rx = "621197", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 6", tx = "22119801", rx = "621198", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 7", tx = "22119901", rx = "621199", header = "6C10F1"),
        Row("g10", "Импульс впрыска цилиндра 8", tx = "22119A01", rx = "62119A", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 1", tx = "22162F01", rx = "62162F", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 2", tx = "22163001", rx = "621630", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 3", tx = "22163101", rx = "621631", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 4", tx = "22163201", rx = "621632", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 5", tx = "22163301", rx = "621633", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 6", tx = "22163401", rx = "621634", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 7", tx = "22163501", rx = "621635", header = "6C10F1"),
        Row("g10", "Коррекция цилиндра 8", tx = "22163601", rx = "621636", header = "6C10F1"),
        // GM · Duramax LML
        Row("g5", "Давление топлива", tx = "2200A2", rx = "6200A2", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // GM · Duramax L5P
        Row("g3", "Температура масла КПП", tx = "221940", rx = "621940", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g3", "Статус регенерации", tx = "220063", rx = "620063", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g3", "Температура выхлопа 4", tx = "2200D4", rx = "6200D4", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        Row("g3", "Температура выхлопа 5", tx = "220051", rx = "620051", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // Nissan Titan · Diesel · 2016–2019
        Row("g13", "Температура гидротрансформатора · Температура в поддоне АКПП", tx = "212A", rx = "612A", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g13", "Проскальзывание гидротрансформатора", tx = "2140", rx = "6140", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g13", "Момент двигателя", tx = "2168", rx = "6168", header = "07E1", hint = "Ожидаемая пара CAN 7E1 → 7E9"),
        Row("g13", "Угол впрыска", tx = "223049", rx = "623049", header = "07E0", hint = "Ожидаемая пара CAN 7E0 → 7E8"),
        // International · Navistar
        Row("nav", "Замедлитель", hint = "Виртуальный источник ECM. Отдельного блока по этому адресу нет.", sa = 15),
        Row("nav", "Предиктивный круиз-контроль PCC", sa = 17),
        Row("nav", "Комбинация приборов EGC", sa = 23),
        Row("nav", "Компас", hint = "Может периодически пропадать из списка источников.", sa = 28),
        Row("nav", "Кузовной контроллер ESC", hint = "Для PayStar в справочнике отмечен вариант MSM.", sa = 33),
        Row("nav", "Информационный дисплей VID / DID", sa = 40),
        Row("nav", "Моторный тормоз", hint = "Сообщения создаёт ECM.", sa = 41),
        Row("nav", "Передний радар Bendix Wingman / WABCO OnGuard", sa = 42),
        Row("nav", "Монитор давления в шинах SmarTire", sa = 51),
        Row("nav", "Блок освещения LCM", hint = "Только 0508097, Phase 2, например LT, RH, HV, MV.", sa = 55),
        Row("nav", "Задний климатический модуль HVAC", hint = "Для 0508097 Phase 2 на общей сети 250 кбит/с. В других исполнениях возможна частная кузовная сеть и сообщение через кузовной контроллер.", sa = 58),
        Row("nav", "Контроллер дозирования DCU", sa = 61),
        Row("nav", "Управление нейтрализацией ACM", sa = 85),
        Row("nav", "Блок клавиш AGSP3", hint = "Обменивается по J1939, хотя у соседних клавиш может быть J1708.", sa = 132),
        Row("nav", "Модуль Iteris", sa = 139),
        Row("nav", "Интерфейс Qualcomm / PeopleNet", sa = 142),
        Row("nav", "Независимые часы SART", sa = 150),
        Row("nav", "Дополнительная панель SIC", sa = 167),
        Row("nav", "Процессор Safety Direct, Bendix Fusion", hint = "Расположен над камерой на ветровом стекле.", sa = 209),
        Row("nav", "PAM или предупреждение о выезде из полосы LDW", hint = "Для Fusion возможна камера LDW. Конкретную роль нужно уточнить по комплектации.", sa = 232),
        Row("nav", "Блок клавиш MUX №1", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 151),
        Row("nav", "Блок клавиш MUX №2", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 152),
        Row("nav", "Блок клавиш MUX №3", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 153),
        Row("nav", "Блок клавиш MUX №4", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 154),
        Row("nav", "Блок клавиш MUX №5", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 155),
        Row("nav", "Задняя левая дверь", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 233),
        Row("nav", "Задняя правая дверь", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 234),
        Row("nav", "Передняя дверь водителя", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 236),
        Row("nav", "Передняя дверь пассажира", hint = "Только 0508097 Phase 2 · LT, RH, HV, MV. Частная сеть 125 кбит/с.", sa = 237),
        // DTNA · Freightliner
        Row("dt", "Основной контроллер двигателя CPC / ECM", sa = 0),
        Row("dt", "Второй контроллер двигателя MCM / ECM 2", sa = 1),
        Row("dt", "Управление скоростью IPM / PCC", sa = 17),
        Row("dt", "Контроллер газовой системы CNG", sa = 18),
        Row("dt", "Контроллер рулевого управления SAS", sa = 19),
        Row("dt", "Панель приборов ICU / RX", sa = 23),
        Row("dt", "Климатический модуль FCU", sa = 25),
        Row("dt", "Кузовной контроллер SSAM / SAM-CAB / BHM", sa = 33),
        Row("dt", "Центральный шлюз CGW", sa = 37),
        Row("dt", "Контроль дистанции RDF / OnGuard", sa = 42),
        Row("dt", "Подвеска ECAS", sa = 47),
        Row("dt", "Управление кабиной MSF / SHM / ECC", sa = 49),
        Row("dt", "Стояночный климат ParkSmart", sa = 58),
        Row("dt", "Нейтрализация выхлопа ACM", sa = 61),
        Row("dt", "Дополнительный отопитель ACU", sa = 69),
        Row("dt", "Контроллер шасси CHM / SAM-Chassis", sa = 71),
        Row("dt", "Телематический модуль CTP / VT", sa = 74),
        Row("dt", "Многофункциональная камера MPC", sa = 127),
        Row("dt", "Расширитель клавиш SEM 1", sa = 128),
        Row("dt", "Экран OnGuard", sa = 160),
        Row("dt", "Мост связи прицепа 3", sa = 184),
        Row("dt", "Мост связи прицепа 2", sa = 192),
        Row("dt", "Мост связи прицепа 1", sa = 200),
        Row("dt", "Камера Bendix", sa = 209),
        Row("dt", "Блок обработки изображения VRDU", sa = 232),
        Row("dt", "Дверной модуль DCMD", sa = 236),
        Row("dt", "Дверной модуль DCMP", sa = 237),
        Row("dt", "Тахограф TCO", sa = 238),
        Row("dt", "Вспомогательная силовая установка APU", sa = 247),
    )

}
