package ru.traksos.minidiagnostic

/** Isuzu N, TK4-24 selected in the tester. USB evidence, SPP still needs field validation.
 * Fixed CDP+ exchange only. The menu year is not a VIN or an ECU identification.
 * Neither the letter k nor the 2000 parameter establishes the physical bus or pin. */
internal object MiniIsuzuTk4 {
    const val id = "ISUZU_N_TK4_24"
    const val title = "Тормоза · ABS TK4-24"
    const val option = "2016 · ABS TK4-24"
    const val check = "Только для блока ABS TK4-24. Проверьте маркировку блока и совместимость штатного разъёма и кабеля CDP+ по документации машины. Проверка по Bluetooth пробная. Читаем ошибки однократно, без удаления."
    const val confirmed = "ISUZU_N_TK4_24_CABLE_CONFIRMED"
    const val command = "*608_6C_29_F1_19_D2_FF_00"
    private const val open = "*655_6C_F1"
    private const val setup = "*605_k_2000_6C_29_F1_3F"
    private const val method = "Isuzu ABS TK4-24 · CDP+ 655 · 19 D2 FF 00"
    private const val channel = "ЭБУ 0x29 · тестер 0xF1 · заголовок 6C"
    private const val description = "Цепь датчика скорости заднего колеса. Возможны обрыв или короткое замыкание."
    private const val verify = "Сторона требует сверки. В полевой записи указано правое колесо, в руководстве Isuzu N (5A4, таблица 11) — левое. Сверьте исполнение ABS и схему шасси."
    private val ready = Regex("""\*1 [0-9]{4}""")
    private val visit = Regex("""VISIT_V[A-F0-9]{8}_ISUZU_N_TK4_24""")

    fun events(plan: MiniDriverPlan): List<String> {
        require(plan.isTk4 && plan.current())
        return listOf(confirmed, "FIELD_PROFILE_" + id)
    }

    fun valid(plan: MiniDriverPlan, events: List<String>, selection: String): Boolean =
        plan.isTk4 && plan.current() && events == this.events(plan) &&
            visit.matches(selection.substringBefore(" · ")) && selection == selection.substringBefore(" · ") + " · " + plan.title

    // Whole decimal lines as returned by CDP+. No counter, DTC status mask or
    // repeated-record rule is derived from one positive sample.
    // The USB reader observed one space before CR in each *608 response.
    // SPP removes the CR only. Do not normalize other whitespace or fields.
    private fun payload(line: String) = line.removeSuffix(" ")
    fun decode(line: String): List<String>? = when (payload(line)) {
        "*108 241 41 89 66 83 16 89 0 0 210" -> listOf("C0253")
        "*108 241 41 89 0 0 210" -> emptyList()
        else -> null
    }

    // Keep an unseen two-byte chassis word only as an unverified observation.
    // Preserve all other bytes of the one-record envelope, including its suffix.
    private val one = Regex("""\*108 241 41 89 ([0-9]{1,3}) ([0-9]{1,3}) 16 89 0 0 210""")
    private val chassis = Regex("C[0-3][0-9A-F]{3}")
    private fun candidate(line: String): String? {
        val fields = one.matchEntire(payload(line))?.groupValues ?: return null
        val hi = fields[1].toInt()
        val lo = fields[2].toInt()
        if (hi !in 0x40..0x7f || lo !in 0..255 || hi.toString() != fields[1] || lo.toString() != fields[2]) return null
        val word = ((hi and 63) shl 8) or lo
        if (word == 0 || word == 0x253) return null
        return "C" + word.toString(16).uppercase().padStart(4, '0')
    }
    private fun rawCode(code: String): String {
        val hex = (code.drop(1).toInt(16) or 0x4000).toString(16).uppercase()
        return hex.take(2) + " " + hex.takeLast(2)
    }

    private fun block(codes: List<String>, closed: Boolean): MiniScanBlock =
        MiniScanBlock(id, title, codes, complete = closed, responded = true,
            readNote = when {
                closed -> null
                codes.singleOrNull() != "C0253" -> "Возможный код. Формат списка требует сверки."
                else -> "Ответ получен, завершение сеанса не подтверждено."
            },
            origins = codes.mapIndexed { i, code -> MiniFaultOrigin(id, i, code, method, channel, null) })

    fun fault(row: MiniScanBlock, index: Int): MiniDriverFault? {
        val origin = row.originAt(index) ?: return null
        if (row.id != id || row.title != title || origin.method != method || origin.channel != channel ||
            !chassis.matches(origin.record)) return null
        if (origin.record != "C0253") {
            if (row.complete) return null
            return MiniDriverFault(id, index, origin.record, "Код требует сверки",
                "Ответ той же длины с другим кодом. Назначение не подтверждено.",
                "Сохраните журнал и сравните с показанием прибора для этого блока.",
                true, false, "Байты кода · " + rawCode(origin.record) + "\n" + channel, origin)
        }
        return MiniDriverFault(id, index, "C0253", "Активность неизвестна", description, verify,
            false, false, "C0253 · 42 53\n$channel\n$verify", origin)
    }

    fun resultText(plan: MiniDriverPlan, attempt: MiniFieldVisit, rows: List<MiniScanBlock>): String {
        require(plan.isTk4 && plan.current() && attempt.group == id)
        val r = rows.singleOrNull { it.id == id && it.title == title && it.responded && !it.refused && !it.linkOnly }
        val text = when {
            r == null -> "Подтверждённый список ошибок ABS не получен."
            r.complete && r.codes.isEmpty() -> "В ответе блока ABS ошибок нет."
            r.codes.size == 1 && fault(r, 0) != null && r.codes[0] != "C0253" ->
                "Возможный код " + r.codes[0] + " · " + rawCode(r.codes[0]) +
                    ". Формат и полнота списка не подтверждены.\nСчитано через $method · $channel"
            r.codes.size == 1 && fault(r, 0) != null -> "C0253 · $description\n$verify\nСчитано через $method · $channel" +
                if (r.complete) "" else "\nЗавершение сеанса не подтверждено."
            else -> "Ответ неполный или формат списка не распознан."
        }
        return "TrakSOS Mini · ${plan.title}\nОпрос ${attempt.id}\n$text\n"
    }

    /** The caller owns the exclusive SPP lease, session journal, cancellation and socket close. */
    fun run(plan: MiniDriverPlan, ask: (String, Long) -> String, event: (String) -> Unit,
            pause: (Long) -> Unit = { Thread.sleep(it) }): MiniBenchResult {
        require(plan.isTk4 && plan.current())
        fun request(cmd: String) = ask(cmd, 5000L)
        var codes: List<String>? = null
        var tentative: String? = null
        var opened = false
        var closed = false
        var failed = false
        var reason = "Адаптер не подтвердил открытие."
        try {
            if (CdpPreparation.run({ request(it) }, ScaniaS6.AdapterIdentity()) != "READY")
                return MiniBenchResult(MiniBenchOutcome.FAILED, "Адаптер не готов. ABS не запрашивалась.")
            event("TK4_OPEN")
            opened = true
            if (request(open) == "*1") {
                reason = "Настройка адаптера не подтверждена."
                if (request(setup) == "*2000") {
                    // In the USB recording the status check followed setup by 3.41 s.
                    pause(3500L)
                    reason = "Канал ABS не готов."
                    if (ready.matches(request("*203"))) {
                        event("TK4_LIST_REQUEST")
                        val reply = request(command)
                        codes = decode(reply)
                        if (codes == null) tentative = candidate(reply)
                        reason = if (reply == "*255" || reply == "*No respons") "Нет ответа блока ABS."
                            else "Новый формат ответа ABS. Сохраните журнал для сверки."
                        event(when (codes?.size) {
                            0 -> "TK4_EMPTY_REPLY"
                            1 -> "TK4_C0253_REPLY"
                            else -> "TK4_UNKNOWN_REPLY"
                        })
                    }
                }
            }
        } catch (e: Exception) {
            if (e is InterruptedException) Thread.currentThread().interrupt()
            failed = true
            reason = "Связь с адаптером прервалась."
        } finally {
            // After a timeout/cancellation the stream may still contain outstanding bytes.
            // Never send more commands on a broken stream. The SPP owner tears it down.
            if (opened && !failed) try {
                if (request("*607") == "*1") {
                    val first = request("*203")
                    closed = when {
                        first.matches(Regex("""\*0 [0-9]{4}""")) -> true
                        ready.matches(first) -> {
                            pause(300L)
                            KnorrRead.idle { request(it) }
                        }
                        else -> false
                    }
                }
                event(if (closed) "TK4_CLOSED" else "TK4_CLOSE_FAILED")
            } catch (e: Exception) {
                if (e is InterruptedException) Thread.currentThread().interrupt()
                failed = true
            }
        }
        val result = codes
        val complete = result != null && closed && !failed
        val rows = when {
            result != null && (result.isNotEmpty() || complete) -> listOf(block(result, complete))
            tentative != null -> listOf(block(listOf(tentative), false))
            else -> emptyList()
        }
        val note = when {
            tentative != null -> "Возможный код $tentative. Список не подтверждён. Сохраните журнал."
            result == null -> "$reason Ошибки не прочитаны."
            result.isNotEmpty() -> "ABS TK4-24 · получен код C0253."
            complete -> "ABS TK4-24 · блок вернул пустой список."
            else -> "Пустой список ABS не подтверждён."
        }
        return MiniBenchResult(if (complete) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            note + if (closed) "" else " Завершение сеанса не подтверждено.",
            transportIssue = failed || !closed, blocks = rows)
    }
}
