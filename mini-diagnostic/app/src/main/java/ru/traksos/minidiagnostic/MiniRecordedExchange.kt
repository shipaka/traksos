package ru.traksos.minidiagnostic

/** Only complete exchanges inside a single adapter channel. No transport or hardware access. */
internal class MiniRecordedExchange {
    enum class State(val label: String) {
        LIST("Список"), ID("Идентификация"), GAP("Нет результата"), INFO("Справка")
    }
    data class Row(val session: Int, val number: Int, val title: String, val state: State, val detail: String)
    data class Report(val source: String, val rows: List<Row>, val skipped: Int, val sessions: Int)
    private val rows = mutableListOf<Row>()
    private var skipped = 0
    private var sessions = 0
    private var pairs = 0
    private val pgr = Regex("""\*66A_1_250_18DA([0-9A-F]{2})FA_18DAFA\1_000_0""")
    private val can = Regex("""\*66A_1_(250|500)_((?:18|1C)DA[0-9A-F]{4})_((?:18|1C)DA[0-9A-F]{4})_000_0""")
    private val knorrPage = Regex("""\*606_1_A1_0([1-6])""")
    private val obd = Regex("""\*ISO 15765-4 \(CAN (11|29)-(250|500)\)""")
    private val man by lazy {
        MiniProfileIndex.rows.filter { it.make == "MAN" && it.state == "k3" && !it.excluded }
            .associateBy { "*6" + it.pattern }
    }

    fun channel(index: Int): Channel {
        require(++sessions <= 2048)
        return Channel(index)
    }
    fun finish(source: String) = Report(source, rows.sortedBy { it.number }, skipped, sessions)

    inner class Channel(private val index: Int) {
        private var opening = ""
        private var ack: String? = null
        private var addr = ""
        private var priorId: String? = null
        private var readyTk = false
        private var obdName = ""
        private var pendingWabco = 0
        private var wabcoSetup = 0
        private var firstPage = 0
        private val pages = mutableListOf<String>()

        private fun add(no: Int, title: String, state: State, detail: String) {
            if (rows.size < 512) rows += Row(index, no, title, state,
                if (detail.length <= 900) detail else detail.take(880) + "… (часть списка)")
            else skipped++
        }
        private fun gap(no: Int, name: String, r: String?) {
            val text = when (r) {
                null -> "Нет полного ответа в записи."
                "*255" -> "Адаптер вернул *255. Данных блока нет."
                "*No respons" -> "Адаптер не получил ответа."
                "*!" -> "Адаптер отклонил запрос."
                "*2", "*256" -> "Получено только подтверждение адаптера."
                else -> "Ответ не соответствует проверенному формату."
            }
            add(no, name, State.GAP, text)
        }
        private fun list(no: Int, name: String, codes: List<String>) {
            add(no, name, State.LIST, if (codes.isEmpty()) "В ответе пустой список."
                else "Записей · ${codes.size}. Коды · ${codes.joinToString(", ")}")
        }
        private fun partial() {
            if (firstPage != 0) add(firstPage, "Knorr · 4F0 / 4F1", State.GAP,
                "Неполная последовательность. Получено страниц · ${pages.size}.")
            firstPage = 0
            pages.clear()
        }
        fun reset() {
            partial()
            if (pendingWabco != 0) finishWabco(pendingWabco, null)
            opening = ""
            ack = null
            addr = ""
            priorId = null
            readyTk = false
            obdName = ""
            pendingWabco = 0
            wabcoSetup = 0
        }

        // Describe only the adapter responses recorded before 606T. Neither is a trailer ID.
        private fun finishWabco(no: Int, r: String?) {
            val setup = when {
                ack != "*256" -> "Нет подтверждения настройки 66B."
                wabcoSetup == 2 -> "Подтверждены 66B и два шага настройки E8 (608F01 и 606P001)."
                addr.startsWith("18CEC8E8") -> "Подтверждена 66B. Оба шага настройки E8 не подтверждены вместе."
                else -> "Подтверждена настройка 66B."
            }
            val status = when {
                no == pendingWabco -> "Проверка 606T не найдена."
                r == null -> "После 606T нет полного ответа."
                r == "*2" -> "После 606T ответил только адаптер."
                else -> "Нет распознанного ответа блока на 606T."
            }
            add(no, "TEBS · $addr · проверка связи", State.GAP, "$setup $status")
            pendingWabco = 0
            wabcoSetup = 0
        }

        fun accept(no: Int, q: String, r: String?) {
            require(++pairs <= 100000)
            if (q.startsWith("*607") || q == "*60b" || q == "*60bc") {
                reset()
                return
            }
            if ((q.startsWith("*65") && !q.startsWith("*652")) || q.startsWith("*66") ||
                q.startsWith("*64") || q.startsWith("*63") || q.startsWith("*61")) {
                reset()
                opening = q
                ack = r
                addr = pgr.matchEntire(q)?.groupValues?.get(1).orEmpty()
                when {
                    q == TrailerIso7638.F1 ||
                        q == "*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#" -> {
                        addr = if (q == TrailerIso7638.F1) "18CEC8F1 / 18CEF1C8" else "18CEC8E8 / 18CEE8C8"
                        pendingWabco = no
                    }
                    q.startsWith("*667_0_500_") -> {
                        val label = when (q.removePrefix("*667_0_500_")) {
                            "24A_54A_64A_24A_01_3E_00_00_00_00_00_00_400_3E#" -> "Isuzu F · 4HK1 · 24A / 54A / 64A"
                            "7E0_5E8_7E8_7E0_01_3E_00_00_00_00_00_00_400_20#" -> "Isuzu N · 4HK1TS · 7E0 / 5E8 / 7E8"
                            "7E2_5EA_7EA_7E2_01_3E_00_00_00_00_00_00_400_20#" -> "КПП · 7E2 / 5EA / 7EA"
                            else -> "CDP+ · 667 · 500 кбит/с"
                        }
                        gap(no, label, r)
                    }
                    q == "*619_07_80_28_F1_01_3E" -> gap(no, "Isuzu · профиль ABS ESC · 28", r)
                    q == "*619_07_80_C0_F1_01_3E" -> gap(no, "CDP+ · 619 · адрес C0", r)
                    q == "*65B_6E_250" || q == "*65B_6E_500" -> {
                        val name = "J1939 · ${q.takeLast(3)} кбит/с"
                        if (r == "*!" || r == null || r == "*255") gap(no, name, r)
                        else add(no, name, State.INFO, "Зафиксирован выбор сети. Списки DM1/DM2 здесь не проверяются.")
                    }
                    q.startsWith("*64B_03_") -> {
                        val v = man[q]
                        if (v != null) add(no, "MAN · ${v.key} · ${v.role}", State.INFO,
                            "Совпал шаблон ${v.ref}. Открытие не подтверждает модель блока или чтение ошибок.")
                        else if (q == "*64B_03_81_2A_F0_3E")
                            gap(no, "MAN · 2A и ключ 2AA расходятся", null)
                    }
                    q == MiniIsuzuTk4.open && r != "*1" -> gap(no, "Isuzu · TK4-24 · открытие", r)
                    addr.isNotEmpty() && r != "*256" -> gap(no, "PGR · $addr · открытие", r)
                }
                return
            }
            if (q.startsWith("*652")) {
                obdName = if (opening == "*650" && ack == "*1" && q == "*652_9_8" && r != null)
                    obd.matchEntire(r)?.value?.drop(1).orEmpty() else ""
                if (q == "*652_9_8" && obdName.isEmpty()) gap(no, "Поиск протокола OBD", r)
                return
            }
            if (pendingWabco != 0) {
                if (q == "*606T") {
                    finishWabco(no, r)
                    return
                }
                if (addr.startsWith("18CEC8E8")) {
                    wabcoSetup = when {
                        q == "*608F01_00" && r == "*1 0" -> 1
                        wabcoSetup == 1 && q == "*606P001_0C02C820_FF_FF_FF_FF_FF_FF_FF_FF" && r == "*1" -> 2
                        else -> 0
                    }
                }
            }
            if (q == MiniIsuzuTk4.setup || q == MiniIsuzuTk4.command) {
                if (q == MiniIsuzuTk4.setup) {
                    readyTk = opening == MiniIsuzuTk4.open && ack == "*1" && r == "*2000"
                    if (!readyTk) gap(no, "Isuzu · TK4-24 · настройка", r)
                } else {
                    val codes = if (readyTk && r != null) MiniIsuzuTk4.decode(r) else null
                    if (codes == null) gap(no, "Isuzu · TK4-24 · 29 / F1", r)
                    else list(no, "Isuzu · TK4-24 · 29 / F1", codes)
                }
                return
            }
            if (q.startsWith("*605") && readyTk) readyTk = false
            if (q == "*608 01 03" || q == "*608 01 07" || q == "*608 01 0A") {
                val label = if (q.endsWith("03")) "Сохранённые" else if(q.endsWith("0A")) "Постоянные" else "Ожидающие"
                val codes = if (obdName.isNotBlank()) obdCodes(q, r) else null
                if (codes == null) gap(no, "OBD · $label", r)
                else list(no, "$obdName · $label", codes)
                return
            }
            if (opening == "*66C_6E_125_0_4F0_4F1" && ack == "*2") {
                knorr(no, q, r)
                return
            }
            if (!q.startsWith("*608_") && !q.startsWith("*609_")) return
            if (opening.startsWith("*66A_") && ack == "*256") {
                canReply(no, q, r)
                return
            }
            if (ack == "*2" && (opening.startsWith("*64B_07_") || opening.startsWith("*644_07_"))) {
                if (q.endsWith("_22_F1_86")) {
                    val id = r?.let { MiniEcuIdentity.check("MP3", opening, q, it) }
                    val state = id?.status
                    if (state == MiniEcuIdentity.Status.PART || state == MiniEcuIdentity.Status.PART_CONFLICT) {
                        val address = opening.split('_')[3]
                        val note = when {
                            state == MiniEcuIdentity.Status.PART -> "Сверить с маркировкой."
                            address == "91" -> "Роль блока по меню неоднозначна."
                            else -> "Один номер у BA, 32 и 98. Проверить адрес."
                        }
                        add(no, "MP3 · $address · F1 86", State.ID, "Возможный номер A${id.tag}. $note")
                    } else gap(no, "MP3 · F1 86", r)
                    return
                }
                // Two alternative *archive* openings precede TX 47408 and 56528.
                // Live readers may have a different opening, or be link-only.
                val alternative = when (opening) {
                    "*644_07_81_07_F2_3E" -> AddressedFaultProfile.ECU_07
                    "*644_07_80_98_F2_02_3E_01" -> AddressedFaultProfile.ECU_98
                    else -> null
                }
                val profile = alternative?.takeIf { it.request == q } ?: AddressedFaultProfile.entries.singleOrNull {
                    it.opening == opening && it.request == q && (it.canReadList || it.fieldRequest != null)
                } ?: return
                val title = "MP3 · " + profile.label.removeSuffix(" · только связь") +
                    if (profile.archiveOnly || !profile.canReadList) " · архив" else ""
                val details = if (r == null) null else profile.summary(r)
                if (details == null || r == null) gap(no, title, r)
                else list(no, title, profile.screenCodes(r).map { it.removePrefix("Код ") })
            }
        }

        private fun canReply(no: Int, q: String, r: String?) {
            val route = can.matchEntire(opening)?.groupValues ?: return
            val sc = addr.isNotEmpty() && (q == "*608_1A_80" || q == "*608_17_FF_FF")
            if (!sc && !q.startsWith("*608_22_") && !q.startsWith("*608_19_")) return
            val name = if (sc) "PGR · $addr" else "UDS · ${route[2]} / ${route[3]}"

            val data = decimal(r)
            val prefix = if (sc) "PGR" else "UDS"
            val fields = q.removePrefix("*608_").split('_')
            if (fields.any { it.length != 2 || it.any { c -> c !in "0123456789ABCDEF" } }) {
                gap(no, name, null)
                return
            }
            val request = fields.joinToString("")
            val res = if (data == null) null else MiniProfileExchange.read(
                "$prefix: ${route[1]} ${route[2]} $request > ${route[3]} $data")
            if (res == null) {
                if (sc && q == "*608_1A_80") priorId = null
                gap(no, name, r)
                return
            }
            val state = when (res.kind) {
                MiniProfileExchange.Kind.IDENTIFICATION -> State.ID
                MiniProfileExchange.Kind.TABLE -> State.LIST
                MiniProfileExchange.Kind.COUNT, MiniProfileExchange.Kind.SUPPORTED -> State.INFO
                else -> State.GAP
            }
            if (sc && q == "*608_1A_80" && state != State.ID) priorId = null
            val detail = when {
                state == State.ID && sc -> {
                    val nameOnly = res.text.substringBefore(". Маркеры").removePrefix("Scania · PGR · адрес $addr · ")
                    val digits = MiniOemLabelIndex.pgrCandidate(addr, requireNotNull(data))
                    val display = nameOnly + (digits?.let { " · возможный номер $it" } ?: "")
                    if (display == priorId) return
                    priorId = display
                    display
                }
                state == State.ID -> {
                    val did = request.drop(2)
                    val part = res.part?.let { MiniOemLabelIndex.byPart(it) }
                    if (part != null) "DID $did · ${part.identifier} · ${part.scope} · ${part.system}"
                    else "Получен ответ на DID $did. Исполнение требует проверки."
                }
                state == State.LIST && sc -> res.text.substringAfter("адрес $addr · ")
                    .substringBefore(" Идентификация") + if (priorId != null) " ID получен в этом канале."
                    else " ID не подтверждён в этом канале."
                else -> res.text
            }
            add(no, name, state, detail)
        }

        private fun knorr(no: Int, q: String, r: String?) {
            val title = "Knorr · 4F0 / 4F1"
            if (q == "*608_22_00_00") {
                if (r != null && KnorrRead.candidate(r))
                    add(no, title, State.ID, "Ответ на 22 00 00 · ${decimal(r)?.takeLast(8)}. Версию блока сверить.")
                else gap(no, title, r)
                return
            }
            val page = knorrPage.matchEntire(q)?.groupValues?.get(1)?.toInt()
            if (page == null) {
                if (pages.isNotEmpty() && q.startsWith("*60") && q != "*606_T") partial()
                return
            }
            if (page == 1) partial()
            if (page != pages.size + 1 || r == null) {
                if (firstPage != 0) partial() else gap(no, title, r)
                return
            }
            if (page == 1) firstPage = no
            pages.add(r)
            // Read only from this list, never a connected adapter.
            var i = 0
            val codes = ArrayList<Int>()
            val status = KnorrRead.list({ pages.getOrNull(i++) ?: "*!" }, codes)
            when {
                status == "COMPLETE" -> list(firstPage, title, codes.map(Int::toString))
                status == "EMPTY_MARKER" -> add(no, title, State.INFO,
                    "Получен маркер конца на первой странице. Пустой список не подтверждён.")
                i > pages.size && page < 6 -> return
                else -> { partial(); return }
            }
            firstPage = 0
            pages.clear()
        }
    }

    private fun decimal(raw: String?): String? {
        if (raw == null || !raw.startsWith('*') || raw.length > 1600) return null
        val out = StringBuilder()
        for (s in raw.drop(1).split(' ')) {
            val x = s.toIntOrNull() ?: return null
            if (x !in 0..255 || s != x.toString()) return null
            out.append(x.toString(16).uppercase().padStart(2, '0'))
        }
        return out.toString()
    }

    private fun obdCodes(q: String, r: String?): List<String>? {
        if (r == null || r.length > 1600) return null
        val prefix = if (q.endsWith("03")) "*01 43 " else if(q.endsWith("0A")) "*01 4A " else "*01 47 "
        if (!r.startsWith(prefix)) return null
        val bytes = r.removePrefix(prefix).split(' ')
        if (bytes.any { it.length != 2 || it.any { c -> c !in "0123456789ABCDEF" } }) return null
        val n = bytes[0].toInt(16)
        if (n == 255 || bytes.size != 1 + 2 * n) return null
        val out = bytes.drop(1).chunked(2).map { (hi, lo) ->
            val x = hi.toInt(16)
            if (hi + lo in setOf("0000", "FFFF")) return null
            "${"PCBU"[x shr 6]}${(x shr 4) and 3}${hi[1]}$lo"
        }
        return out.takeIf { it.distinct().size == n }
    }
}
