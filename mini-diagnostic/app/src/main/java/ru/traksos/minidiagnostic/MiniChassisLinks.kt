package ru.traksos.minidiagnostic

/**
 * Additional exact keys for the driver screen only. The years narrow a menu,
 * never infer the actual harness or the generation from the calendar year.
 * Source tables and the physical boundaries are listed in docs/PROJECT_MAP.md.
 */
internal object MiniChassisLinks {
    enum class Family { MACK_HD, VOLVO_VN, MD17, MD21, PACCAR }
    private val cd = CdpJ1939Route.CAN_6_14_500
    private val chassis = CdpJ1939Route.CAN_3_11_250

    data class Variant(
        val make: String, val model: String, val years: IntRange, val family: Family,
        val configuration: String, val engine: MiniObdVehicle? = null
    ) {
        val round get() = engine == null
        val label = "$model · $configuration · " + if (round) "9 контактов C/D + F/G" else "две сети OBD13"
        private val event = "DUAL_" + family.name + "_" + model.uppercase()
        val primary: MiniDriverStep = engine?.let { MiniDriverStep.Engine(it) }
            ?: MiniDriverStep.Network(cd,event + "_CD")
        val secondary = MiniDriverStep.Network(chassis,event + if (round) "_FG" else "_311")
        val requirement: String get() {
            if (!round) return "США / Канада · $model, $configuration. Только дизель, штатная 16-контактная колодка OBD13, " +
                "прямой кабель. Сверьте поддержку OBD двигателя на 6H/14L, 500 кбит/с. Исключены Cummins, газ, электротяга и новая архитектура VN(4)."
            val type = when(family) {
                Family.MD17 -> "Mack MD, до VECU5. По схеме US2017 на C/D выведена DL10 Cummins."
                Family.MD21 -> "Mack MD с VECU5, выпуск с 01.01.2025. По схеме US2021 на C/D выведена DL10 Cummins."
                else -> "Дизель США / Канада с двигателем MY2017 или новее. Только схема OBD CAN + Vehicle CAN, без экспорта и газа."
            }
            return "$model · $configuration. $type Зелёная Type II на 9 контактов. " +
                "Подтвердите J1939 500 кбит/с на C/D и изолированную от второй пары разводку C → 6, D → 14 CDP+. " +
                "Исключены электроисполнения и нестандартные схемы."
        }
        val check: String get() = if (!round)
            "Проверьте отдельную J1939 DL1 на 3H/11L, 250 кбит/с. Нужен прямой кабель с обеими независимыми парами 6/14 и 3/11."
        else "Отдельная J1939 " + (if (family == Family.PACCAR) "Vehicle CAN" else "DL1") +
            " 250 кбит/с на F/G. Второй этап только для проверенного двухканального переходника F → 3, G → 11 CDP+ " +
            "при сохранении C → 6, D → 14. Обычная колодка Type II не гарантирует такую разводку. " +
            "При неизвестной схеме, J1708 на F/G или одном канале отключите второй этап. H/J не использовать."

        fun networkEvents(step: MiniDriverStep.Network): List<String> {
            require(step == primary || step == secondary)
            val link = when {
                step == primary -> "CD_614_500"
                round -> "FG_311_250"
                else -> "OBD13_311_250"
            }
            val offer = MiniSelectedSae.Offer(listOf(step.route),if (step == primary) requirement else check,step.scope)
            return offer.events(offer.routes,true,true) + "CHASSIS_${link}_CONFIRMED"
        }
    }

    val profiles = buildList {
        // Mack USA192690927 pp. 95–105, 112. Earlier edition pp. 78–86.
        // Keep the existing AN/GR 2021–24 pairs untouched.
        fun heavy(model: String, years: IntRange, variant: String, obd: MiniObdVehicle) {
            add(Variant("Mack",model,years,Family.MACK_HD,"$variant · VECU5",obd))
        }
        heavy("Pinnacle",2022..2025,"PI · MP8",MiniObdVehicle.MACK_PI)
        heavy("TerraPro",2022..2025,"TE · MP7 или MP8",MiniObdVehicle.MACK_TE)
        heavy("LR",2022..2025,"MP7",MiniObdVehicle.MACK_LR)
        heavy("Anthem",2025..2025,"AN · MP8",MiniObdVehicle.MACK_AN)
        heavy("Granite",2025..2025,"GR · MP8",MiniObdVehicle.MACK_GR)
        // Volvo USA179994963 pp. 42–52, 61, 65, 67. Strictly the diesel VN
        // electrical installation, not the generic VNR/VNX OBD entry.
        for (model in listOf("VNR","VNX"))
            add(Variant("Volvo",model,2022..2024,Family.VOLVO_VN,"VN · D13 · VECU5",MiniObdVehicle.VOLVO_V5))

        // One physical 9-pin socket. Do not combine the old MD 9-pin and
        // 16-pin choices. Both pairs here belong to the same green socket.
        for (model in listOf("MD6","MD7")) {
            add(Variant("Mack",model,2022..2024,Family.MD17,"B6.7 · US2017"))
            add(Variant("Mack",model,2025..2025,Family.MD21,"B6.7 · US2021 · VECU5"))
        }
        // PACCAR 2017 manuals, 2.1 m architecture only. Avoid the VECU01 change.
        for (model in listOf("T680","T880")) add(Variant("Kenworth",model,2017..2018,Family.PACCAR,"OBD CAN + Vehicle CAN"))
        for (model in listOf("567","579")) add(Variant("Peterbilt",model,2017..2018,Family.PACCAR,"OBD CAN + Vehicle CAN"))
    }
    private val keys = profiles.associateBy { it.make to it.label }.also { require(it.size == profiles.size) }
    fun lookup(make: String, model: String) = keys[make to model]
    fun years(make: String, model: String) =
        lookup(make,model)?.years?.toList() ?: MiniObdApplications.years(make,model)
    fun find(v: MiniSelectedRead?): Variant? {
        if (v == null || v.system != null) return null
        return lookup(v.make,v.model)?.takeIf { v.year in it.years }
    }
    fun expand(t: TruckCandidate): TruckCandidate {
        val added = profiles.filter { it.make == t.maker && MiniTruckPicker.exclusionReason(t.maker,it.label) == null }
            .map { it.label }
        return if (added.isEmpty()) t else t.copy(families = (t.families + added).distinct())
    }

    // Only the two lines of a documented direct cable may be preselected.
    // F/G is always off initially, even if a previous truck used it.
    fun paired(plan: MiniDriverPlan, p: Variant): Boolean =
        !p.round && p == find(plan.truck) && plan.primary == listOf(p.primary) &&
            plan.extra == listOf(p.secondary) && plan.current()

    // OEM SA tables are in hex. DL10 and OBD CAN do not inherit an inventory
    // of controllers from DL1, nor does the external body-builder gateway.
    private val titles = mapOf(
        0 to "EMS · двигатель", 3 to "TECU · коробка передач", 5 to "GSECU · селектор",
        6 to "GSECU · правый селектор LR", 11 to "ABS · тормоза", 15 to "EB · моторный тормоз",
        17 to "VECU · автомобиль", 23 to "IC · приборы", 42 to "ACB · адаптивный круиз",
        47 to "ECS · подвеска", 61 to "ACM · нейтрализация"
    )
    fun addresses(p: Variant): Map<Int,String> {
        val sources = when(p.family) {
            Family.MD17 -> listOf(0,3,5,11,15,17,23)
            Family.MD21 -> listOf(0,3,11,15,17,23,42,61)
            Family.PACCAR -> emptyList()
            else -> titles.keys.filter { it != 6 || (p.family == Family.MACK_HD && p.model == "LR") }
        }
        return sources.associateWith { titles.getValue(it) }
    }

    // Passive ID reference from DL1 only. Exclude rows with blank source
    // columns, and translated Ext CAN traffic. The same PGN can have several SAs.
    private val data = mapOf(
        0 to setOf(65269,64891,65110,64946,64947,64948,64892,61444,61443,65247,
            65263,65251,61440,65270,65266,65271,65260),
        3 to setOf(61442,61445,65272),
        11 to setOf(61441,65215,64964,65134,61449,65103),
        // Source 15 for ERC1 applies before 2007 only. Retain the SA in the address list.
        17 to setOf(65269,65265,65264),
        23 to setOf(57344,65198,65269,65276,65254,65217),
        42 to setOf(65135)
    )
    private val descriptions = mapOf(
        57344 to "Состояние переключателей кабины · CM1",
        61440 to "Ретардер · ERC1",
        61441 to "Электронное управление тормозами · EBC1",
        61442 to "Управление КПП · ETC1",
        61443 to "Двигатель · EEC2",
        61444 to "Двигатель · EEC1",
        61445 to "Управление КПП · ETC2",
        61449 to "Курсовая устойчивость · VDC2",
        64891 to "Заполнение сажевого фильтра",
        64892 to "Состояние сажевого фильтра",
        64946 to "Параметры газов внутри системы очистки",
        64947 to "Выхлоп на выходе системы очистки",
        64948 to "Выхлоп на входе системы очистки",
        64952 to "Готовность диагностики · DM26",
        64964 to "Удержание на подъёме · I-Shift или mDrive",
        65103 to "Курсовая устойчивость · VDC1",
        65110 to "Уровень реагента SCR",
        65134 to "Скорость колёс с высоким разрешением",
        65135 to "Адаптивный круиз-контроль",
        65198 to "Давление воздуха в пневмосистеме",
        65215 to "Скорость колёс",
        65217 to "Пробег с высоким разрешением",
        65226 to "Активные ошибки · DM1",
        65247 to "Двигатель · EEC3",
        65251 to "Конфигурация двигателя",
        65254 to "Дата и время",
        65260 to "Идентификация автомобиля · VIN",
        65263 to "Давление и уровни жидкостей двигателя",
        65264 to "Отбор мощности · Mack",
        65265 to "Круиз-контроль и скорость автомобиля",
        65266 to "Расход топлива",
        65269 to "Температура и давление воздуха",
        65270 to "Впуск и выпуск двигателя",
        65271 to "Электропитание",
        65272 to "Жидкости КПП",
        65276 to "Показания приборной панели"
    )
    fun messages(p: Variant, sa: Int): Set<Int> {
        if (p.family == Family.PACCAR || p.family == Family.MD17) return emptySet()
        val base = data[sa].orEmpty()
        return when {
            sa == 0 && p.family != Family.MD21 -> base + setOf(65226,64952)
            // The PTO rows say Mack even in the Volvo table. EBC5 is
            // specified for I-Shift/mDrive, not this Cummins MD selection.
            sa == 17 && p.family == Family.VOLVO_VN -> base - 65264
            sa == 11 && p.family == Family.MD21 -> base - 64964
            else -> base
        }
    }
    fun source(p: Variant, id: Long): String? {
        if (id !in 0L..0x1FFFFFFFL) return null
        val sa = (id and 255L).toInt()
        val value = (id ushr 8).toInt() and 0x3FFFF
        // In PDU1 the low byte is DA. Both page bits remain part of the PGN.
        val pdu1 = ((value ushr 8) and 255) < 240
        val pgn = if (pdu1) value and 0x3FF00 else value
        if (pgn !in messages(p,sa)) return null
        val target = if (pdu1) " · DA 0x" + MiniKwpServices.hex(value and 255) else ""
        return descriptions.getValue(pgn) + " · PGN $pgn · SA 0x" + MiniKwpServices.hex(sa) +
            target + " · " + addresses(p).getValue(sa)
    }
    fun observed(p: Variant, rows: List<MiniScanBlock>): List<String> {
        val names = addresses(p)
        return rows.mapNotNull { row ->
            if (!row.responded || row.refused || row.networkSystem == null) return@mapNotNull null
            val sa = row.id.substringAfter('/').toIntOrNull()?.takeIf { it in 0..253 } ?: return@mapNotNull null
            val link = when(row.id) {
                chassis.name + "/" + sa -> if (p.round) "F/G" else "3/11"
                cd.name + "/" + sa -> if (p.round) "C/D" else return@mapNotNull null
                else -> return@mapNotNull null
            }
            val role = if (link == "C/D") null else names[sa]
            val evidence = when {
                row.linkOnly -> "только идентификация"
                row.listRead && row.activeResult != null && row.storedResult != null -> "получены оба списка"
                else -> "неполные данные"
            }
            "$link · SA 0x" + MiniKwpServices.hex(sa) + (role?.let { " · $it" } ?: "") + " · " + evidence
        }
    }
}
