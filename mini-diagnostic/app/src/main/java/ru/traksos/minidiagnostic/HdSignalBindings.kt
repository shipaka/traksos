package ru.traksos.minidiagnostic

import java.util.Locale

/** Offline cross-reference by system function. No OEM addresses are used as CAN sources. */
internal class HdSignalBindings private constructor(
    private val pgn: Int?, private val spn: Int?, private val requested: String?,
    private val observed: MiniJ1939Observation?, val error: String?
) {
    private enum class Family(val key: String, val label: String, val groups: Set<Int>) {
        ENGINE("motor", "Двигатель", setOf(61443,61444,65243,65253,65257,65262,65263,65266,65270,65276,64976,65130)),
        GEAR("gear", "Коробка передач", setOf(61442,61445,65272)),
        BRAKE("brake", "Тормоза", setOf(61441,65265)),
        RETARDER("retarder", "Тормоз-замедлитель", setOf(61440)),
        TACHO("tacho", "Тахограф", setOf(65132)),
        AIR("air", "Пневмосистема", setOf(65198)),
        EXHAUST("exhaust", "Очистка выхлопа", setOf(65110,64891,64946,64830,61454,61455)),
        VEHICLE("vehicle", "Общие данные машины", setOf(65248,65265,65269,65271,65276))
    }

    companion object {
        private val rules = listOf(
            Family.ENGINE to "mb_(?:bus_)?mcm|volvo(?:bus)?_?(?:mid128|d5k|d8k|d9b|d11k|d13c|d13k)|ren_mid128|renault_dti(?:8|11|13)|manedc(?:17|7|7c32v35v8)|scaems",
            Family.GEAR to "mb_tcm|volvo(?:bus)?_?(?:mid130|tecu|ishift|geartronic)|renault_?(?:mid130|tecu|optidriver2)|scagms(?:opc4|opc5|tms1|zf3)|zf_astronic2|allison_gen5",
            Family.BRAKE to "mb_(?:bus_)?(?:abs|ebs)|volvo(?:bus)?_(?:mid136|abs|ebs|ebsgen3)|ren_(?:ebsbasic|ebsfull)|renault_ebs|man_ebs5|scaebs7",
            Family.AIR to "mb_eapu|volvo_apm|renault_apm|sca_?aps[12]|volvo_mid185_airdrier",
            Family.EXHAUST to "mb_(?:bus_)?acm|volvo(?:bus)?_?(?:mid233|acm)|ren_adblue|renault_acm|manadbluev28bosch|scaeec3",
            Family.VEHICLE to "volvo_vmcu|renault_vmcu|mb_(?:bus_)?cpc|volvobus_mid144_vecu|manffr|manptm5?|sca_?coo[678]"
        ).map { (family, pattern) -> family to Regex("^[89]hd(?:$pattern)(?:_|$)") }

        private val metadata by lazy {
            TruckSystem.values().flatMap { MiniParameterCatalog.graphs(it) }
                .flatMap { graph -> graph.channels.map { it.id to Triple(graph.title, it.title, it.unit) } }.toMap()
        }

        @JvmStatic fun special(term: String) = term.startsWith("pgn=") || term.startsWith("spn=") ||
            term.startsWith("block=") || term.startsWith("sa=") || '#' in term

        @JvmStatic fun prepare(terms: Array<String>): HdSignalBindings {
            fun bad(reason: String) = HdSignalBindings(null,null,null,null,reason)
            val keys = terms.filter { special(it) }
            val byKey = keys.groupBy { if ('#' in it) "#" else it.substringBefore('=') }
            if (byKey.values.any { it.size != 1 }) return bad("Укажите каждый фильтр один раз.")
            fun value(key: String) = byKey[key]?.single()?.substringAfter('=')
            val pg = value("pgn")?.toIntOrNull()
            val sp = value("spn")?.toIntOrNull()
            val kind = value("block")
            if ("pgn" in byKey && (pg == null || pg !in 0..262143)) return bad("Нужен десятичный PGN.")
            if ("spn" in byKey && (sp == null || sp !in 1..524287)) return bad("Нужен десятичный SPN.")
            if (kind != null && Family.values().none { it.key == kind } && kind != "unknown")
                return bad("block=motor, gear, brake, retarder, tacho, air, exhaust, vehicle или unknown")
            val frame = byKey["#"]?.single()
            val sa = value("sa")
            if (frame == null && sa == null) return HdSignalBindings(pg,sp,kind,null,null)
            if (frame == null || sa == null || !Regex("[0-9a-f]{2}").matches(sa) ||
                !Regex("[0-9a-f]{8}#[0-9a-f]{16}").matches(frame))
                return bad("Для кадра нужны ID#16HEX и независимо установленный адрес sa=XX.")
            val id = frame.substringBefore('#').toLong(16)
            if (id > 0x1FFFFFFF) return bad("ID за пределами 29 бит.")
            val bytes = frame.substringAfter('#').chunked(2).map { it.toInt(16).toByte() }.toByteArray()
            val obs = MiniJ1939Parameters.decode(id.toInt(),true,bytes,sa.toInt(16))
                ?: return bad("Источник не совпал или группа не поддерживается декодером J1939.")
            if (pg != null && pg != obs.pgn) return bad("PGN кадра не совпадает с фильтром.")
            return HdSignalBindings(obs.pgn,sp,kind,obs,null)
        }
    }

    private val detailed = pgn != null || spn != null
    private val selected by lazy {
        MiniJ1939Parameters.signals.filter {
            (pgn == null || it.pgn == pgn) && (spn == null || it.spn == spn || (spn == 4154 && it.spn == 513))
        }
    }
    // Exact names from Scan.mdb sections 050/051/053/069/111. Do not infer by ID alone.
    private fun classify(protocol: String) = when (val name = protocol.lowercase(Locale.ROOT)) {
        // Scan.mdb sections 049, 050, 051, 061, 062, 111 and 120.
        "8hdmb_tco_1", "9hdmb_tco_000206", "9hdmb_tco_all", "9hdrenault_tacho_1",
        "9hdrenaultmid220", "9hdvolvo_tacho_1", "9hdvolvobus_mid220_tachograph_1",
        "9hdvolvomid220_fe_fl", "9hdvolvomid220_pid" -> Family.TACHO
        "9hdmanintarder", "9hdmanpritarder_1", "9hdscagmsret_1", "9hdscagmsret_opc5_1",
        "9hdvolvobus_mid222_retarder_1", "9hdvolvobus_retarder_at2412c_1", "9hdvolvomid222_pid" -> Family.RETARDER
        "9hdvolvomid144_fe_fl", "9hdvolvomid144_nr2", "9hdrenaultmid144" -> Family.VEHICLE
        "9hdren_mid185_1" -> Family.AIR
        "9hdscaoc9_euro6_1", "9hdscaoc9_euro6_2" -> Family.ENGINE
        else -> rules.firstOrNull { it.second.containsMatchIn(name) }?.first
    }


    // A group can carry fields for unrelated systems.
    private fun applies(family: Family, field: MiniJ1939Signal): Boolean {
        if (field.pgn !in family.groups) return false
        return when {
            field.pgn == 65276 -> (field.spn == 95) == (family == Family.ENGINE)
            family == Family.BRAKE && field.pgn == 65265 -> field.spn in setOf(597,70,84)
            else -> true
        }
    }

    fun accepts(protocol: String, hd: Boolean): Boolean {
        if (error != null) return false
        if (!detailed && requested == null) return true
        if (!hd) return false
        val family = classify(protocol)
        if (requested != null && (family?.key ?: "unknown") != requested) return false
        return !detailed || (family != null && selected.any { applies(family,it) })
    }

    private val descriptions = mutableMapOf<Family, String>()
    fun describe(protocol: String): String {
        val family = classify(protocol) ?: return "\nБлок не определён по профилю. Автопривязка отключена."
        return descriptions.getOrPut(family) {
            buildString {
                append("\n${family.label} · block=${family.key}")
                if (!detailed) {
                    append("\nСправочно J1939 · PGN " + family.groups.sorted().joinToString())
                    selected.firstOrNull { applies(family,it) }?.let {
                        append("\nПоиск формулы · spn=${it.spn} или pgn=${it.pgn}")
                    }
                } else {
                    append("\nСправочные формулы J1939. Совместимость с ЭБУ не подтверждена.")
                    observed?.let { append("\nКадр · SA 0x" + it.source.toString(16).uppercase().padStart(2,'0')) }
                    for (field in selected.filter { applies(family,it) }) {
                        val meta = metadata[field.channel]
                        val unit = meta?.third.orEmpty()
                        append("\nPGN ${field.pgn} · SPN ${field.spn} · ${meta?.first ?: field.channel} · ${meta?.second.orEmpty()}")
                        append("\nБайт ${field.offset + 1}")
                        if (field.length > 1) append("–${field.offset + field.length} LE")
                        if (field.bitMask == 3L) append(" · сдвиг ${field.bitShift}, маска 3")
                        append(" · raw ≤ ${field.maxRaw} · raw × ${field.scale}")
                        if (field.bias != 0.0) append(" + (${field.bias})")
                        append(" $unit")
                        if (field.noxReady) append(" · требуется готовность NOx")
                        observed?.let { append("\nВ кадре · " + (it.values[field.channel]?.let { n -> "$n $unit" } ?: "недоступно")) }
                        if (field.spn == 513) {
                            append("\nSPN 4154 · B1 >> 4, только 0–7 · прибавить n × 0,125 % к SPN 513")
                            observed?.let { append("\nУточнённый момент · " + (it.preciseTorque?.let { n -> "$n %" } ?: "недоступно")) }
                        }
                    }
                    val fields = selected.filter { applies(family,it) }
                    for (calc in HdDerivedFields.all) {
                        if (fields.none { it.pgn == calc.pgn && it.spn in calc.inputs }) continue
                        append("\nРасчёт Mini · ${calc.label} · ${calc.formula}")
                        observed?.let { frame ->
                            val n = calc.value(frame)
                            append(" · " + (n?.let { String.format(Locale.ROOT,"%.3f",it) + " " + calc.unit }
                                ?: "недоступно"))
                        }
                    }
                }
            }
        }
    }
}
