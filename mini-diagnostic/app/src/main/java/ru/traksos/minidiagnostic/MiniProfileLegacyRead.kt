package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

internal object MiniProfileLegacyRead {
    // Renault Trucks 70 627, September 2008. B-3. Datamax and FMS are separate gateways.
    // https://www.scribd.com/document/614553001/70627-en-Fault-Code-Identification
    private val dxi = mapOf(
        128 to "G002", 130 to "G020", 136 to "G005", 140 to "D001", 141 to "G100", 142 to "G101",
        144 to "G001", 150 to "G004", 163 to "G025", 166 to "G104", 179 to "G018",
        184 to "G027", 185 to "G051", 214 to "G026", 216 to "G012", 220 to "D004",
        222 to "G021", 223 to "G019", 249 to "G003"
    )
    private val fmi = listOf("выше рабочего диапазона", "ниже рабочего диапазона",
        "нестабильные или неверные данные", "высокое напряжение", "низкое напряжение",
        "малый ток или обрыв", "большой ток или замыкание на массу", "нет ожидаемой механической реакции",
        "частота, период или длительность импульса вне нормы", "неверный интервал обновления",
        "неверная скорость изменения", "вид сбоя не определён", "неисправность электронного компонента",
        "нарушена калибровка", "особые указания изготовителя", "резерв SAE J1587")
    private val names = MiniProfileLegacyNames
    private val ids = Regex("""(?i)\b(PSID|SID|PID)\s*[:=]?\s*(\d{1,3})\b""")

    fun origin(v: Variant): String {
        val mid = v.connection.mid ?: return ""
        if (v.make == "Renault Trucks") {
            // Renault Trucks, Méthode de dépannage des bus J1939/J1587, section F.
            // https://fr.scribd.com/document/939624430/BUS-J1939-J1587
            if(mid==233)return "Renault DXi · G030 · дозирование реагента. Только исполнение SCR по схеме J1587-1, раздел F."
            val part = dxi[mid] ?: return ""
            return "Renault DXi · $part · справочник 70 627, 09.2008. Kerax DXi 11, Magnum DXi, Midlum DXi, Premium DXi 7/11. Сверить исполнение." +
                when(mid){
                    141 -> " Шлюз Datamax."
                    179 -> " Шлюз FMS."
                    else -> ""
                }
        }
        if (v.make != "Volvo") return ""
        return when {
            mid == 250 -> "Volvo FM/FH · рулевое колесо, справочник дисплея, стр. 107."
            mid == 150 && "_ecs2_" in v.name -> "Volvo ECS2 · группа 72, MID 150."
            mid == 136 && "_ebs_gen3_" in v.name -> "Volvo EBS Gen3 · группа 59, 20096141."
            mid == 130 && "_ishift_" in v.name -> "Volvo I-Shift · группа 43, сверить версию TECU."
            else -> ""
        }
    }

    private fun sid(mid: Int, n: Int): String? = when (mid) {
        128 -> names.motor[n]
        130 -> names.trans[n]
        136 -> names.abs[n]
        140 -> names.dash[n]
        150 -> names.ecs[n]
        else -> null
    }

    fun meaning(v: Variant, kind: String, n: Int): String? {
        val mid = v.connection.mid ?: return null
        if (kind == "PID") return when {
            n == 194 -> "Таблица ошибок"
            n == 234 -> "Идентификация ПО"
            n == 243 -> "Идентификация компонента"
            mid == 128 -> names.enginePid[n]
            mid == 130 -> names.gearPid[n]
            else -> null
        }
        if (kind == "SID") {
            if (mid == 136 && (v.make == "Renault Trucks" || "_ebs_gen3_" in v.name))
                names.brake[n]?.let { return it }
            return sid(mid,n)
        }
        if (kind != "PSID" || origin(v).isBlank()) return null
        val group = if (v.make == "Volvo") "v$mid" else "r$mid"
        return names.proprietary[group]?.get(n)
    }

    private val failure = Regex("""(?i)\bFMI\s*[:=]?\s*(\d{1,2})\b""")
    data class Code(val kind: String, val number: Int, val mode: Int? = null)
    fun code(q: String): Code? {
        val hit = ids.find(q) ?: return null
        return Code(hit.groupValues[1].uppercase(),hit.groupValues[2].toInt(),failure.find(q)?.groupValues?.get(1)?.toInt())
    }
    fun strip(q: String) = failure.replaceFirst(ids.replaceFirst(q, " "), " ")
    fun label(v: Variant, code: Code): String? = meaning(v,code.kind,code.number)?.let {
        val mode = code.mode
        if (mode != null && mode !in fmi.indices) return null
        "MID ${v.connection.mid} · ${code.kind} ${code.number} · $it" +
            (if (mode == null) "" else " · FMI $mode · ${fmi[mode]}")
    }

    data class Report(val target: Int, val title: String, val codes: List<LegacyTruckDtc> = emptyList()) {
        fun matches(v: Variant) = v.connection.mid == target
        fun lines(v: Variant): String {
            if (!matches(v)) return ""
            return codes.joinToString("\n") { c ->
                val type = when (c.kind) {
                    LegacyIdKind.EXPANDED_UNRESOLVED -> "PID ${256+c.identifier} · расширенный, FMI неизвестен"
                    else -> {
                        val desc = meaning(v,c.kind.name,c.identifier)
                        "${c.kind} ${c.identifier}" + (desc?.let { " · $it" } ?: "") +
                            (c.fmi?.let { " · FMI $it · ${fmi[it]}" } ?: "")
                    }
                }
                type + (if (c.active) " · активная" else " · неактивная") +
                    (c.occurrence?.let { " · счётчик $it" } ?: "")
            }
        }
    }

    // CDP text has neither a MID nor a wire checksum. A typed MID is a filter only.
    private val adapter = Regex("""(?i)MID\s*(\d{3})\s+(\*194 [0-9 ]+)""")
    fun cdp(text: String): Report? {
        val match = adapter.matchEntire(text.trim()) ?: return null
        val mid = match.groupValues[1].toInt()
        if (mid !in 128..255) return null
        val rows = TruckJ1587.cdpRecords(match.groupValues[2]) ?: return null
        return Report(mid, "CDP+ · записей ${rows.size}. MID $mid введён вручную. В строке *194 нет адреса отправителя.", rows)
    }

    // Only one independently delimited message or an explicitly grouped sequence.
    // The J1587 component subject can be different from the transmitting MID.
    fun read(text: String): Report? {
        if (text.length > 800 || !text.substringBefore(':').trim().equals("J1587",true)) return null
        val chunks = text.substringAfter(':',"").split('+')
        if (chunks.size !in 1..16) return null
        val frames = chunks.map { chunk ->
            val tokens = chunk.trim().split(Regex("\\s+"))
            if (tokens.size > 1 && tokens.any { it.length != 2 }) return null
            val h = tokens.joinToString("")
            if (h.length !in 8..42 || h.length % 2 != 0 || !h.all { it in "0123456789abcdefABCDEF" }) return null
            h.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        }
        val value = if (frames.size == 1) {
            val b = frames.single()
            val pid = b[1].toInt() and 255
            if (pid == 128 || pid == 234) {
                val mid = MiniProfileRouteNotes.fromFrame(text)?.mid ?: return null
                if (pid == 234) return Report(mid,"MID $mid · идентификатор ПО, PID 234 · ${b.size-4} байт")
                return Report(mid,"Запрос к MID $mid · PID ${b[2].toInt() and 255}. Ответ не представлен.")
            }
            TruckJ1587.decode(b)
        } else TruckJ1587.decodeSections(frames)
        return when (value) {
            is LegacyTruckCapture.Component -> Report(value.subject,
                "Отправитель MID ${value.mid} · блок MID ${value.subject} · ${value.make} · ${value.model}")
            is LegacyTruckCapture.Table -> Report(value.mid,
                "MID ${value.mid} · PID 194 · " + if (value.codes.isEmpty()) "пустая таблица этого блока"
                else "записей ${value.codes.size}. Расшифровка в карточке зависит от исполнения.", value.codes)
            else -> null
        }
    }
}
