package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** Read-only catalogue. A match describes a recording, never permission to transmit. */
internal enum class CardProof(val label: String) {
    REPLY("Запись с ID и таблицей ошибок"),
    OPEN("Открытие без ID блока"),
    DEMO("Только деморежим"),
    COMPARE("Сходный маршрут"),
    TEMPLATE("Шаблон открытия"),
    MID("J1587 · нет точного открытия"),
    PAIR("Пара CAN без открытия"),
    PARTIAL("Неполные данные"),
    CONFLICT("Конфликт адреса"),
    ARCHIVE("Вне грузового поиска")
}

/** SAE J1587 FEB2002 A.128. Only the parameter section of a message in a log.
 * The sender MID and J1708 checksum are absent. This is not a CDP opening or a wire frame. */
internal data class MiniJ1587Reference(val mid: Int, val parameter: Int, val label: String) {
    private fun hex(n: Int) = n.toString(16).uppercase().padStart(2, '0')
    val lookup get() = "80 " + hex(parameter) + " " + hex(mid)
    val line get() = "$label · PID $parameter · $lookup"
}

internal data class MiniProfileCard(
    val title: String,
    val edition: String,
    val component: String,
    val proof: CardProof,
    val command: String,
    val identification: String,
    val connection: String,
    val missing: String,
    val parameters: List<MiniJ1587Reference> = emptyList()
) {
    val parameterGuide get() = if (parameters.isEmpty()) "" else
        "PID 128 · фрагменты запроса в HEX, без MID отправителя и контрольной суммы.\n" +
            parameters.joinToString("\n") { it.line } +
            "\nПроверить MID источника и длину в ответе. Поддержку PID нужно подтвердить на машине."
    val details get() = listOf(title, edition, component, proof.label, command, identification, connection,
        missing, parameterGuide)
}

/** Diagram references are scoped to one manual. Never interpret a schematic label as a bus ID. */
internal object MiniProfileCards {
    // Volvo FH/FM 2007, component index p.121. Renault Trucks NT diagnostics 2014 p.7.
    private val fhFm = mapOf(
        128 to "A14", 130 to "A13B", 136 to "A12 ABS / A21 EBS", 140 to "A03",
        141 to "A125", 142 to "A102", 144 to "A17", 146 to "A34", 150 to "A16",
        163 to "A20", 166 to "A77", 179 to "A94", 184 to "A59", 203 to "A22 / A126",
        214 to "A31", 216 to "A27", 219 to "B120", 220 to "A33", 222 to "A13C",
        223 to "A109", 231 to "A09", 232 to "A15", 249 to "A36"
    )
    private val dxi = mapOf(
        128 to "EMS2", 130 to "TECU", 136 to "EBS / ESP", 140 to "IC04 / IC05",
        141 to "DMAX GW / TGW", 144 to "VECU", 150 to "ECS", 163 to "IMMO",
        166 to "TPM", 179 to "FMS-GW", 184 to "RASEC", 185 to "APM", 203 to "TTU",
        214 to "AECU", 216 to "FCU", 220 to "TACHO", 223 to "GLGW / GSECU",
        233 to "ADS", 249 to "BBM"
    )
    // Wiring Diagram FH4, XA, component list. Electronic systems Actros 963, CAN overview.
    private val fh4 = mapOf(
        "ACM" to "A174", "APM" to "A177", "EBS" to "A21", "IC" to "A03",
        "CIOM" to "A160", "HMIIOM" to "A161", "FCIOM" to "A162", "CCIOM" to "A163",
        "RCIOM" to "A164", "LECM" to "A168", "VMCU" to "A187", "TGW" to "A125",
        "WRG" to "A212", "SID" to "A155 / A156", "SRS" to "A15", "FLS" to "B238",
        "LPOS" to "A176", "DACU" to "A26", "SEM" to "A231", "AUDIO" to "A07",
        "DDM" to "A165L / A165R", "PDM" to "A165L / A165R"
    )
    private val actros = mapOf(
        "ICUC" to "A1", "CGW" to "A2", "CPC" to "A3", "MCM" to "A4",
        "TCM" to "A5", "SCH" to "A8", "RCM" to "A11", "EAPU" to "A18",
        "CLCS" to "A26", "MSF" to "A43", "VRDU" to "A53", "ACM" to "A60"
    )
    // Numbered components for diagram lookup only. No cross-generation fitment.
    private val pgr = mapOf(
        "COO" to "E30", "VIS" to "E32 CUV", "BMU" to "E81", "MGU" to "E82",
        "APS" to "E56", "AUS" to "E33 / E92 / E100", "AWD" to "E65", "BWEBCI" to "E111",
        "BWS" to "E57", "CLIMATEACC" to "E17", "CSS" to "E11", "DIS" to "E70", "FLC" to "E101",
        "GMSOPC" to "E28", "GMSTMS" to "E28", "GMSZF" to "E28", "ICL" to "O1A / O1B",
        "OCS" to "E103", "RTI" to "E73", "SMS" to "E18"
    )
    private val tgs = mapOf(
        "EBS5" to "A402", "EDC7" to "A435", "ECAS2" to "A143", "FFR" to "A403",
        "HYDRODRIVE" to "A626", "KSM" to "A312", "INST" to "A407", "ZBR2" to "A302"
    )
    private val truckNames = mapOf(
        "CCM" to "Климат", "FLS" to "Датчик переднего обзора", "LPOS" to "Контроль полосы и объектов",
        "VMCU" to "Главный блок управления автомобилем", "ALARM" to "Сигнализация",
        "AUDIO" to "Аудиосистема", "BBM" to "Модуль надстройки", "CIOM" to "Центральный модуль ввода и вывода",
        "FCIOM" to "Передний модуль шасси", "CCIOM" to "Центральный модуль шасси",
        "RCIOM" to "Задний модуль шасси", "HMIIOM" to "Интерфейс водителя",
        "DACU" to "Помощь водителю", "DDM" to "Дверь водителя", "PDM" to "Дверь пассажира",
        "LECM" to "Оборудование жилой зоны кабины", "SID" to "Дополнительный дисплей",
        "TGW" to "Шлюз телематики", "WRG" to "Шлюз радиоуправления", "SEM" to "Мультимедиа и сервисы",
        "GEARTRONIC" to "КПП"
    )
    private val mbNames = mapOf(
        "CPC" to "Управление силовым агрегатом", "MSF" to "Панель переключателей",
        "SCH" to "Модуль сигналов рамы", "RCM" to "Ретардер", "CLCS" to "Управление уровнем рамы",
        "VRDU" to "Помощь водителю", "PSM" to "Параметрируемый модуль", "SAS" to "Датчик угла руля"
    )
    private val scania = mapOf(
        "VIS" to "Обзор и освещение", "AUS" to "Аудиосистема", "BWS" to "Надстройка",
        "CSS" to "Пассивная безопасность", "LAS" to "Замки и сигнализация", "EEC" to "Контроль выбросов",
        "AHSATA" to "Воздушный отопитель", "AHSWTA" to "Жидкостный отопитель", "AHSCTS" to "Таймер отопителя"
    )
    private val man = mapOf("PTM" to "Управление силовым агрегатом", "TBM" to "Телематика",
        "LGS" to "Контроль полосы", "ADBLUE" to "Дозирование AdBlue")
    private val prefix = Regex("^[89]hd(?:allison|volvo|renault|ren|mb|sca|man|zf)_?")
    private val wheels = Regex("^[468]x[24](?:tri)?$")
    private val engine = Regex("^d(?:ti|xi)?[0-9]{1,2}[a-z]{0,2}$")
    private val features = mapOf(
        "tractor" to "тягач", "rigid" to "одиночное шасси", "pusher" to "ось перед ведущей",
        "tag" to "ось за ведущей", "tridem" to "тридем", "gen2" to "Gen 2", "gen3" to "Gen 3",
        "rear" to "задняя", "1sensor" to "1 датчик", "2sensor" to "2 датчика",
        "high" to "High", "med" to "Med", "std" to "Std", "ind" to "IND",
        "crossover" to "Crossover", "hybrid" to "гибрид", "dual" to "Dual", "euro6" to "Euro 6",
        "ebsbasic" to "EBS Basic", "plus" to "Plus", "ebsfull" to "EBS Full", "full" to "полная",
        "halvluft" to "частичная пневмоподвеска", "fulluft" to "полная пневмоподвеска",
        "at2512c" to "AT2512C", "vt2412b" to "VT2412B", "vt2014b" to "VT2014B", "at2412c" to "AT2412C"
    )

    private fun title(v: Variant, code: String): String {
        val label = when (v.make) {
            "Volvo", "Renault Trucks" -> truckNames[code]
            "Mercedes-Benz" -> mbNames[code]
            "Scania" -> scania.entries.firstOrNull { code.startsWith(it.key) }?.value
            "MAN" -> man.entries.firstOrNull { code.startsWith(it.key) }?.value
            else -> null
        }
        val kind = when {
            v.make == "Volvo" && v.connection.mid == 233 -> "ADS · дозирование AdBlue"
            v.make == "Volvo" && v.connection.mid == 185 -> "APM · подготовка воздуха"
            v.role.isNotBlank() -> v.role
            else -> label.orEmpty()
        }
        if (code.startsWith("MID") && kind.startsWith("MID ")) return kind
        return listOf(code, kind).filter { it.isNotBlank() }.distinct().joinToString(" · ")
    }

    private fun component(v: Variant, code: String): String {
        val mid = v.connection.mid
        if (mid != null) {
            if (v.make == "Renault Trucks") dxi[mid]?.let { return "Renault Trucks DXi · $it" }
            if (v.make == "Volvo") {
                if (mid == 185 || mid == 233) return "Volvo FL · " + if (mid == 185) "APM" else "ADS"
                fhFm[mid]?.let { return "Схема Volvo FH/FM 2007 · $it" }
            }
        } else if (v.make == "Volvo" && v.pattern.startsWith("68_") && v.model != "FE") {
            val label = if (v.role == "Двигатель") "A14 ECM" else fh4[code]
            if (label != null) return "Схема Volvo FH4 · $label"
        } else if (v.make == "Mercedes-Benz" && v.model != "Unimog") {
            actros[code]?.let { return "Схема Actros 963 · $it" }
        } else if (v.make == "Scania" && v.pattern.startsWith("6A_1_250_")) {
            pgr.entries.firstOrNull { code.startsWith(it.key) }?.let {
                return "Перечень Scania PGRT 2004–2016 · " + it.value
            }
        } else if (v.make == "MAN" && v.state != "conflict") {
            if (code.startsWith("PTM")) return "MAN TGS/TGX · PTM SI 3671 · A1124"
            tgs.entries.firstOrNull { code.startsWith(it.key) }?.let {
                return "Схема MAN TGS/TGX K100 · " + it.value
            }
        }
        return ""
    }

    // Only three exact demo profiles in the 25 Dec replay. No transfer by MID alone.
    private val demo = mapOf(
        "9hdvolvo_ebs_gen3_4x2" to "88",
        "9hdvolvomid163_pid" to "A3",
        "9hdvolvomid232_pid" to "E8"
    )

    private fun grade(v: Variant): CardProof = when {
        v.excluded || "_citaro_" in v.name -> CardProof.ARCHIVE
        v.state == "conflict" -> CardProof.CONFLICT
        v.state == "match" && v.make == "Scania" && v.connection.recordedId != null -> CardProof.REPLY
        v.state == "match" -> CardProof.OPEN
        v.make == "Volvo" && v.pattern == "*" && v.sim == "1" && demo[v.name] == v.key -> CardProof.DEMO
        v.connection.mid != null -> CardProof.MID
        v.state == "k3" || v.make == "ZF" -> CardProof.TEMPLATE
        v.connection.comparison != null -> CardProof.COMPARE
        v.connection.requestId != null -> CardProof.PAIR
        else -> CardProof.PARTIAL
    }

    // Same name, same SIM, same template. A different key is only a catalogue link.
    private val byVariant by lazy { MiniProfileIndex.rows.groupBy { Triple(it.name, it.sim, it.pattern) } }
    fun alternate(v: Variant): Variant? {
        if (v.make != "Volvo" || !v.key.startsWith("1F40") || v.excluded) return null
        return byVariant[Triple(v.name, v.sim, v.pattern)].orEmpty().singleOrNull {
            it.make == v.make && !it.excluded && it.key.startsWith("18DA") &&
                it.key.drop(4) == v.key.drop(4) && it.connection.requestId != null
        }
    }

    fun of(v: Variant): MiniProfileCard {
        val parts = v.name.replaceFirst(prefix, "").removePrefix("unimog_").split('_')
        val code = parts.first().uppercase()
        val edition = parts.mapNotNull { when {
            wheels.matches(it) -> it
            engine.matches(it) -> it.uppercase()
            else -> features[it]
        } }.distinct().joinToString(" · ")
        val proof = grade(v)
        if (proof == CardProof.ARCHIVE) {
            val reason = if ("service" in v.name) "Сервисная операция" else "Автобусный профиль"
            return MiniProfileCard(code, edition, "", proof, "Шаблон каталога · " + v.pattern, reason,
                "Подключение отключено", "Вне диагностики грузовиков")
        }
        val c = v.connection
        val command = when (proof) {
            CardProof.REPLY, CardProof.OPEN -> v.opening
            CardProof.DEMO -> "Демо Volvo · *66F_" + v.key
            CardProof.COMPARE -> requireNotNull(c.comparison)
            CardProof.TEMPLATE -> "Из каталога · *6" + v.pattern
            CardProof.PAIR -> "Маска · *6" + v.pattern +
                "\nПоля сверки · " + c.requestId + " и " + c.responseId + ". Окончание неизвестно."
            CardProof.CONFLICT -> "Заблокировано · каталог " + v.pattern
            CardProof.MID -> "Семейство *66F · MID ${c.mid} (0x${v.key}). Точное открытие неизвестно."
            else -> if (v.pattern == "*") "Нет записи открытия" else "Маска каталога · *6" + v.pattern
        }
        val related = alternate(v)
        val details = MiniProfileRouteNotes.identification(v)
        val identification = when {
            details.isNotBlank() -> details + if (related == null) "" else
                "\nПрофиль с тем же именем и SIM · ${related.ref}. Команду не переносить."
            else -> when (proof) {
                CardProof.DEMO -> "Демо · *608_00_F3 (PID 243) и *608_00_C2 (PID 194). " +
                    if (v.key == "E8") "Получено *255, данных нет." else "Первая таблица пустая. Физический MID не установлен."
                CardProof.COMPARE -> if (MiniProfileEvidence.secondary(v)) "Адаптер настроен. Ответа с ID нет." else
                    "Совпадает маршрут в записи с CAN 6/14. Исполнение и SIM не установлены."
                CardProof.TEMPLATE -> if (v.state == "k3") "Нет записи запроса ID и ответа." else "Не подтверждён адрес на линии."
                else -> c.check + if (related == null) "" else
                    "\nДля того же имени и SIM есть ${related.ref} с ключом ${related.key}. Адреса и команды сверять отдельно."
            }
        }
        val point = MiniProfileRouteNotes.connector(v)
        val guide = when {
            point.isNotBlank() -> point
            v.make == "Volvo" && v.pattern.startsWith("68_") && v.model != "FE" ->
                "Только для FH4 по схеме XA · X43 OBD, контакты 6 и 14, провода 7018 и 7019. " + c.instructions
            v.make == "Scania" && v.pattern.startsWith("6A_1_250_") -> {
                val box = if (code.startsWith("GMS")) "Для АКП указана и отдельная розетка K2. " else ""
                "Только PGRT 2004–2016 · K1 на панели приборов. " + box +
                    "Это обозначения разъёмов. Проверить исполнение по схеме шасси. " + c.instructions
            }
            proof == CardProof.REPLY || proof == CardProof.OPEN -> c.instructions
            v.make == "Scania" -> "В журнале Scania CDP+ использовал 6/14. Для этой версии сверить схему. " + c.instructions
            else -> c.instructions
        }
        val gap = when (proof) {
            CardProof.REPLY -> "Сверить исполнение по ID. Несколько профилей могут иметь одинаковый адрес."
            CardProof.OPEN -> "Нужен положительный ответ с ID, затем таблица ошибок того же сеанса."
            CardProof.DEMO -> "Нужна запись с машины с проверяемым MID и кабелем."
            CardProof.COMPARE -> "Нужны полное открытие, SIM ${v.sim} и ответ с ID в одной записи."
            CardProof.MID -> "Проверить кабель, полную команду и фактический источник MID ${c.mid}."
            CardProof.TEMPLATE -> "Нужны запись открытия, подтверждение линии и ответ с ID."
            CardProof.CONFLICT -> "Проверить ключ ${v.key} и поле 2A до любого подключения."
            else -> when {
                c.requestId != null -> "Нужны точное открытие, ответ с ID и чтение ошибок для SIM ${v.sim}."
                c.responseId != null -> "Нужен кадр запроса к ${v.key}. Перестановка байтов недопустима."
                else -> "Нужна полная адресация из журнала. Ключ ${v.key} не определяет адрес."
            }
        }
        val parameters = c.mid?.let { mid ->
            listOf(MiniJ1587Reference(mid, 243, "Блок"), MiniJ1587Reference(mid, 234, "ПО"),
                MiniJ1587Reference(mid, 194, "Ошибки"))
        }.orEmpty()
        return MiniProfileCard(title(v, code), edition, component(v, code), proof, command, identification, guide,
            gap, parameters)
    }
}
