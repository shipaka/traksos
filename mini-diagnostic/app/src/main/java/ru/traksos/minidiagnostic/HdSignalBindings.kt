package ru.traksos.minidiagnostic

import java.util.Locale

/** Offline cross-reference by system function. No OEM addresses are used as CAN sources. */
internal class HdSignalBindings private constructor(
    private val pgn: Int?, private val spn: Int?, private val requested: String?,
    private val observed: MiniJ1939Observation?, val error: String?, private val partInfo:String?=null, private val fit:HdMeasuredScale?=null
) {
    private enum class Family(val key: String, val label: String, val groups: Set<Int>) {
        ENGINE("motor", "Двигатель", setOf(61443,61444,65243,65253,65257,65262,65263,65266,65270,65276,64976,65130)),
        GEAR("gear", "Коробка передач", setOf(61442,61445,65272)),
        BRAKE("brake", "Тормоза", setOf(61441,65265,65274,64881,65196,65215)),
        GAS("gas","Газовое топливо · клапан 1",setOf(65163)),
        PARK("parking","Стояночный тормоз",setOf(65265,65274)),
        AWD("locks","Блокировки дифференциалов",setOf(61446)),
        START("start","Иммобилайзер · причина запрета запуска по EEC1",setOf(61444)),
        IGNITION("ignition","Замок зажигания · напряжение и запуск",setOf(65271,61444)),
        POWER("power","Выключатель АКБ · напряжение и токи сети",setOf(65271)),
        OIL_RET("retarder","Гидрозамедлитель · масло",setOf(61440,65275)),
        RETARDER("retarder", "Тормоз-замедлитель", setOf(61440)),
        TACHO("tacho", "Тахограф", setOf(65132)),
        SHIFT("shift","Управление переключением передач",setOf(61445)),
        FMS("fms","Шлюз FMS",setOf(61444,65217,65265,65253)),
        DASH("dash","Панель приборов",setOf(65217,65248,65265,65276)),
        INTAKE("intake","Давление во впуске",setOf(64976,65270)),
        PTO("pto","Кузовное оборудование · отбор мощности",setOf(65264,65265)),
        KEYS("keys","Рулевое колесо · кнопки круиз-контроля",setOf(65265)),
        PPC("ppc","Прогнозирующее управление · контекст круиз-контроля",setOf(65265)),
        STEERING("steering","Угол рулевого колеса",setOf(61449)),
        AXLE("axle","Управляемая ось · ESC1",setOf(61451)),
        HEAT("heater","Жидкостный отопитель",setOf(65133)),
        AIR_HEAT("heater","Воздушный отопитель",setOf(65133)),
        SERVICE("service","Остаток до ТО",setOf(65216)),
        NAV("navigation","Телематика · положение и движение",setOf(65267,65256)),
        SRS("srs","Пассивная безопасность · BDS и OCSI",setOf(64790,64791)),
        JOINT("joint","Узел сочленения автобуса",setOf(65192)),
        TIMER("timer","Таймер отопителя · состояние системы",setOf(65133)),
        DOORS("doors","Автобус · двери DC2",setOf(64933)),
        ENERGY("energy","Тяговая батарея · запас хода и заряд системы",setOf(64617,64746,64695)),
        PACK("pack","Сетевой заряд всей тяговой батареи",setOf(64746,64695)),
        ASSIST("assist","Рулевое управление · сетевой угол и обороты",setOf(61449)),
        TIRE("tire","Контроль шин",setOf(65268)),
        ADAS("adas","Помощь водителю · сетевые данные ACC и полосы",setOf(65135,61447,61449)),
        RADAR("radar","Передний радар",setOf(65135)),
        LANE("lane","Контроль полосы",setOf(61447)),
        LIGHT("light","Управление освещением",setOf(65088,64972)),
        IO("io","Ввод и вывод · сетевые каналы AUXIO",setOf(65241,42752,42496,42240)),
        PANEL("panel","Панель · органы управления",setOf(64972,64973)),
        DISPLAY("display","Дисплей · выбранная подсветка",setOf(64972)),
        CLIMATE("climate","Климатическая установка",setOf(65269)),
        SUSPENSION("suspension","Пневмоподвеска",setOf(65112,65113,65114)),
        REAR("suspension","Задняя пневмоподвеска",setOf(65112,65113,65114)),
        SINGLE_REAR("suspension","Задняя подвеска с одним датчиком",setOf(65114)),
        NO_PRESSURE("suspension","Подвеска без датчиков давления",setOf(65113,65114)),
        AIR("air", "Пневмосистема", setOf(65198)),
        EXHAUST("exhaust", "Очистка выхлопа", setOf(65110,64891,64946,64830,61454,61455,61475,61476,64833,61478,61479,64827)),
        DOSING("dosing","MAN NONOX · сетевые параметры дозирования",setOf(61475,61476,64833)),
        VEHICLE("vehicle", "Общие данные машины", setOf(65217,65248,65265,65269,65271,65276))
    }

    companion object {
        // Volvo FM Operator Manual, Information display, plus explicit Scan.mdb and Autocom help names.
        private val identifiedOnly = mapOf(
            "9hdvolvo_mid247_1" to "SAE MID 247 · тормоза прицепа №5 по справочнику MID, применение Volvo не подтверждено",
            "9hdmb_icm_0003" to "Unimog · виртуальный модуль управления навесным оборудованием ICM на STCU. Для других моделей не подтверждено",
            "9hdmb_unimog_stcu_0001" to "Спецтехника Unimog · физический блок STCU",
            "9hdmb_bus_smux_000000" to "Автономный мультиплексор SMUX",
            "9hdmb_rkm_000002" to "Модуль рекуперации RKM",
            "9hdmb_ccc_000707" to "Радио и навигация CCC",
            "9hdscabcs_1" to "Интерфейс кузова и шасси BCS",
            // Mercedes bus and truck systems, Scania, MAN and Volvo. BM numbers are not CAN sources.
            "8hdmb_com_1" to "Интерфейс связи",
            "8hdmb_tcc_1" to "Мультимедийный центр TCC",
            "9hdmb_api1_000201" to "Инвертор тягового привода API1",
            "9hdmb_api2_000201" to "Инвертор тягового привода API2",
            "9hdmb_ata_all" to "Противоугонная сигнализация",
            "9hdmb_ccu_000002" to "Холодильная установка",
            "9hdmb_com_000004" to "Интерфейс связи",
            "9hdmb_com_all" to "Интерфейс связи",
            "9hdmb_dcl1_000002" to "Преобразователь постоянного напряжения DC/DC",
            "9hdmb_edcu_000504" to "Управление электроприводом",
            "9hdmb_mdd_000003" to "Дисплей MirrorCam водителя",
            "9hdmb_mdp_000003" to "Дисплей MirrorCam пассажира",
            "9hdmb_srrr_000008" to "Радар ближнего действия · помощь при повороте",
            "9hdmb_tcc_all" to "Мультимедийный центр TCC",
            "9hdsca_dcs1_1" to "Дверь водителя",
            "9hdsca_pds1_1" to "Дверь пассажира",
            "9hdvolvobus_mid164_cecm-c_chassi_1" to "Блок шасси CECM-C",
            // Exact Scan names. Function only, never infer a decoder from a shared ID.
            "8hdmb_bus_mux1_1" to "Мультиплексный модуль · MUX 1",
            "8hdmb_bus_mux2_1" to "Мультиплексный модуль · MUX 2",
            "8hdmb_bus_mux3_1" to "Мультиплексный модуль · MUX 3",
            "8hdmb_bus_mux4_1" to "Мультиплексный модуль · MUX 4",
            "8hdmb_bus_mux5_1" to "Мультиплексный модуль · MUX 5",
            "8hdmb_mux1_2_3_1" to "Мультиплексный модуль · MUX 1–3",
            "8hdmb_mux1_2_3_2" to "Мультиплексный модуль · MUX 1–3",
            "8hdmb_ssam_sca_1" to "Сбор сигналов и управление исполнительными устройствами",
            "9hdmanhydrodrive_1" to "Гидростатический привод передней оси",
            "9hdmantuer_trw_tgx_1" to "Управление дверью TRW",
            "9hdmanzbr2_tgx_1" to "Центральный бортовой компьютер ZBR2",
            "9hdmb_bus_mux1_000401" to "Мультиплексный модуль · MUX 1",
            "9hdmb_bus_mux2_000401" to "Мультиплексный модуль · MUX 2",
            "9hdmb_bus_mux3_000001" to "Мультиплексный модуль · MUX 3",
            "9hdmb_bus_mux4_000001" to "Мультиплексный модуль · MUX 4",
            "9hdmb_bus_mux5_000001" to "Мультиплексный модуль · MUX 5",
            "9hdmb_dcmd_000005" to "Модуль двери водителя",
            "9hdmb_dcmp_000005" to "Модуль двери пассажира",
            "9hdmb_mux6_000002" to "Мультиплексный модуль · MUX 6",
            "9hdmb_unimog_mux1_000401" to "Мультиплексный модуль · MUX 1",
            "9hdmb_unimog_mux2_200" to "Мультиплексный модуль · MUX 2",
            "9hdmb_unimog_mux3_000001" to "Мультиплексный модуль · MUX 3",
            "9hdrenault_ddm_1" to "Дверь водителя",
            "9hdrenault_lecm_1" to "Управление жилой зоной кабины",
            "9hdrenault_pdm_1" to "Дверь пассажира",
            "9hdrenault_vs_1" to "Видеосистема",
            "9hdrenault_wrg_1" to "Шлюз беспроводного пульта",
            "9hdrenaultmid214" to "Сигнализация G026",
            "9hdsca_aus4_1" to "Аудиосистема",
            "9hdsca_inl2_1" to "Внутреннее освещение",
            "9hdscaaus3_1" to "Аудиосистема",
            "9hdscaausm1_1" to "Аудиосистема",
            "9hdscalas2_1" to "Замки и сигнализация",
            "9hdscalas_1" to "Замки и сигнализация",
            "9hdvolvo_ddm_1" to "Дверь водителя",
            "9hdvolvo_lecm_1" to "Управление жилой зоной кабины",
            "9hdvolvo_pdm_1" to "Дверь пассажира",
            "9hdvolvo_sem_1" to "Информационно-развлекательная система",
            "9hdvolvo_vs_1" to "Видеосистема",
            "9hdvolvo_wrg_1" to "Шлюз беспроводного пульта",
            "8hdmb_cgw_1" to "Центральный шлюз CGW · справка Autocom CDS 3986",
            "9hdmb_cgw_all" to "Центральный шлюз CGW · справка Autocom CDS 3986",

            "9hdvolvo_audio_1" to "Аудиосистема",
            "9hdvolvo_alarm_1" to "Сигнализация",
            "9hdrenault_audio_1" to "Аудиосистема",
            "9hdrenault_alarm_1" to "Сигнализация",
            "8hdmb_bus_cgw_1" to "Центральный шлюз CGW · справка Autocom CDS 3986",
            "9hdmb_bus_cgw_020109" to "Центральный шлюз CGW · справка Autocom CDS 3986",
            "9hdmb_cgw_citaro_e_020508" to "Центральный шлюз CGW · справка Autocom CDS 3986",
            "9hdvolvomid214_fe_fl" to "Сигнализация",
            "9hdvolvomid214_pid" to "Сигнализация",
            "9hdvolvomid231_pid" to "Телефон",
            "9hdvolvobus_mid206_radio_1" to "Радио",
            "8hdmb_cds_1" to "Центральная память данных",
            "9hdmb_cds_all" to "Центральная память данных",
            "9hdmb_wspc_000001" to "Беспроводная интеграция смартфона WSPC",
            "8hdman_obdu_1" to "Встроенная диагностика OBDU",
            "9hdrenaultmid231" to "Телефонный модуль · MID 231",
            "9hdsca_alm1_1" to "Охранная сигнализация ALM",
            "9hdsca_cms_1" to "Управление шасси CMS",
            "9hdscasrc_1" to "Модуль связи SRC",
            "9hdsca_mgu_1" to "Инвертор гибридного привода MGU",
        )
        private val rules = listOf(
            Family.ENGINE to "mb_(?:bus_)?mcm|volvo(?:bus)?_?(?:mid128|d5k|d8k|d9b|d11k|d13c|d13k)|ren_mid128|renault_dti(?:8|11|13)|manedc(?:17|7|7c32v35v8)|scaems",
            Family.GEAR to "mb_tcm|volvo(?:bus)?_?(?:mid130|tecu|ishift|geartronic)|renault_?(?:mid130|tecu|optidriver2)|scagms(?:opc4|opc5|tms1|zf3)|zf_astronic2|allison_gen5",
            Family.BRAKE to "mb_(?:bus_)?(?:abs|ebs)|volvo(?:bus)?_(?:mid136|abs|ebs|ebsgen3)|ren_(?:ebsbasic|ebsfull)|renault_ebs|man_ebs5|scaebs7",
            Family.AIR to "mb_eapu|volvo_apm|renault_apm|sca_?aps[12]|volvo_mid185_airdrier",
            Family.EXHAUST to "mb_(?:bus_)?acm|volvo(?:bus)?_?(?:mid233|acm)|ren_adblue|renault_acm|manadbluev28bosch|scaeec3",
            Family.VEHICLE to "volvo_vmcu|renault_vmcu|mb_(?:bus_)?cpc|volvobus_mid144_vecu|manffr|manptm5?|sca_?coo[678]"
        ).map { (family, pattern) -> family to Regex("^[89]hd(?:$pattern)(?:_|$)") }

        internal val metadata by lazy {
            TruckSystem.values().flatMap { MiniParameterCatalog.graphs(it) }
                .flatMap { graph -> graph.channels.map { it.id to Triple(graph.title, it.title, it.unit) } }.toMap()
        }

        @JvmStatic fun special(term: String) = term.startsWith("pgn=") || term.startsWith("spn=") ||
            term.startsWith("slot=") || term.startsWith("fit=") || term.startsWith("part=") || term.startsWith("block=") || term.startsWith("sa=") || '#' in term

        @JvmStatic fun prepare(terms: Array<String>): HdSignalBindings {
            fun bad(reason: String) = HdSignalBindings(null,null,null,null,reason)
            val keys = terms.filter { special(it) }
            val byKey = keys.groupBy { if ('#' in it) "#" else it.substringBefore('=') }
            if (byKey.values.any { it.size != 1 }) return bad("Укажите каждый фильтр один раз.")
            fun value(key: String) = byKey[key]?.single()?.substringAfter('=')
            if ("slot" in byKey) {
                if(terms.size!=1) return bad("Укажите профиль и SPN отдельно.")
                val info=HdMeasuredScale.lookup(value("slot").orEmpty())
                    ?: return bad("Формат slot=протокол:Sim:ID:SPNномер. Для кода состояния добавьте :байт:сдвиг:HEX")
                return HdSignalBindings(null,null,null,null,null,fit=info)
            }
            if ("fit" in byKey) {
                if(terms.size!=1) return bad("Расчёт выполняется отдельно.")
                val scale=HdMeasuredScale.parse(value("fit").orEmpty())
                    ?: return bad("Для кодов состояний используйте slot=. Нужен точный профиль и минимум три разных согласованных значения. Формат fit=протокол:Sim:ID:канал:ед:байт:тип:HEX/значение:HEX/значение:HEX/значение")
                return HdSignalBindings(null,null,null,null,null,fit=scale)
            }
            if ("part" in byKey) {
                if(keys.size!=1)return bad("Ищите номер детали отдельно.")
                val info=HdAutocomReference.door(value("part").orEmpty()) ?: return bad("Исходный номер не найден в таблицах MAN 3596 и 3600.")
                return HdSignalBindings(null,null,null,null,null,info)
            }
            val pg = value("pgn")?.toIntOrNull()
            val sp = value("spn")?.toIntOrNull()
            val kind = value("block")
            if ("pgn" in byKey && (pg == null || pg !in 0..262143)) return bad("Нужен десятичный PGN.")
            if ("spn" in byKey && (sp == null || sp !in 1..524287)) return bad("Нужен десятичный SPN.")
            if (kind != null && Family.values().none { it.key == kind } && kind !in setOf("bus","supplier","hdname","unknown","related","identified","autocom","paired","unpaired"))
                return bad("block=bus, supplier, hdname, motor, gear, shift, fms, brake, retarder, tacho, suspension, dash, intake, pto, keys, ppc, steering, tire, radar, adas, lane, light, io, panel, display, climate, air, exhaust, dosing, vehicle, navigation, srs, joint, timer, doors, energy, pack, assist, axle, heater, service, gas, parking, locks, start, ignition, power, autocom (справка), paired (с парой), unpaired (без пары), related (похожие профили), identified (без формулы) или unknown")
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
        "9hdman_tbm2_1",
        "9hdmb_ctp_000002",
        "9hdvolvomid142_pid",
        "9hdrenault_tgw_1",
        "9hdrenaultmid141",
        "9hdscarti_1",
        "9hdvolvo_tgw_1",
        "9hdvolvobus_tgw_1",
        "9hdvolvomid141_pid",
        "9hdvolvobus_mid203_dynafleet_1",
        "9hdvolvomid203_pid",
        "9hdvolvobus_mid141_dynafleetgateway_1",
        "9hdsca_c300_1",
        "9hdrenaultmid203" -> Family.NAV
        "8hdmb_dcm1_city",
        "8hdmb_dcm2_city",
        "8hdmb_dcm3_city",
        "9hdmb_bus_dcm1_000200" -> Family.DOORS
        "9hdmb_bm01_000500",
        "9hdmb_bm02_000500",
        "9hdmb_bm03_000500",
        "9hdmb_bm04_000500",
        "9hdmb_bm05_000500",
        "9hdmb_bm06_000500",
        "9hdmb_bm07_000500",
        "9hdmb_bm08_000500",
        "9hdmb_bm13_000500",
        "9hdmb_bm14_000500",
        "9hdmb_bm15_000500",
        "9hdmb_bm16_000500",
        "9hdsca_bmu5_1",
        "8hdvolvobus_hpcu_1",
        "9hdmb_vccu_000008" -> Family.PACK
        "9hdmb_ehps_000008","9hdmanehla_can_1" -> Family.ASSIST
        "9hdmbbus_enm_1",
        "9hdmb_bms_000503" -> Family.ENERGY
        "8hdmanrasec_1",
        "9hdmb_asa_000005",
        "9hdsca_est1_1",
        "9hdrenaultmid184",
        "9hdvolvo_mid184_fl_fe_1",
        "9hdvolvomid184_pid",
        "8hdrenault_fas_1",
        "8hdvolvo_fas_1" -> Family.AXLE
        "8hdmb_ith_1",
        "9hdmb_ibh_000401",
        "9hdmand5w_sc_tgx_1",
        "9hdscaahswta1_1",
        "9hdscaahswta2_1" -> Family.HEAT
        "9hdsca_css2_1","9hdscacss_1","9hdmb_srs_00000a","9hdvolvo_srs_1","9hdrenault_srs_1","9hdvolvomid232_pid","9hdrenaultmid232" -> Family.SRS
        "9hdmb_ics_000003","9hdmb_hus_000007","9hdvolvo_sid_1","9hdrenault_sid_1" -> Family.DISPLAY
        "8hdmb_msf_1","9hdmb_msf_00010a","9hdmb_fnpd_00000b","8hdvolvo_hmiiom_1","9hdrenault_hmiiom_1" -> Family.PANEL
        "9hdmb_sch_000354",
        "8hdvolvo_rciom_1",
        "9hdrenault_cciom_1",
        "9hdrenault_ciom_1",
        "9hdrenault_fciom_1",
        "9hdrenault_rciom_1",
        "9hdvolvo_cciom_1",
        "9hdvolvo_ciom_1",
        "9hdvolvo_fciom_1",
        "9hdvolvobus_cciom_1",
        "9hdvolvobus_iocontrolunit_mid187_1" -> Family.IO
        "9hdmb_atc_00000b" -> Family.JOINT
        "9hdscaahscts_1" -> Family.TIMER
        "9hdmanairtronicd2d4_eberspracher_1_tgx_1",
        "9hdscaahsata_1" -> Family.AIR_HEAT
        "8hdmb_ms_1",
        "9hdmbbus_ms_all",
        "9hdren_service_magnum_premium",
        "8hdmanserviceresetptm_1",
        "9hdmanservicereset_1",
        "9hdmanserviceresetptm_1" -> Family.SERVICE
        "9hdmb_tp_all",
        "9hdmb_tp_000002" -> Family.NAV
        "8hdmb_bus_vrdu_1","8hdmb_vrdu_1","9hdvolvo_dacu_1","9hdrenault_dacu_1" -> Family.ADAS
        "9hdman_rom_1", "8hdman_rom2_1" -> Family.RADAR
        "9hdscaa5_1" -> Family.GEAR
        "8hdmbskrzhe" -> Family.HEAT
        "8hdmb_ngt_1",
        "9hdmb_ngt_bus_1027",
        "9hdscagsc_1" -> Family.GAS
        "9hdvolvomid250_pid","9hdvolvobus_mid250_steeringwheel_1" -> Family.KEYS
        "8hdmb_ppc_1" -> Family.PPC
        "9hdman_nonox_1" -> Family.DOSING
        "9hdsca_epb1_1" -> Family.PARK
        "9hdscaawd_1" -> Family.AWD
        "9hdvolvomid163_fe_fl",
        "9hdvolvomid163_pid",
        "9hdrenaultmid163" -> Family.START
        "9hdmb_eis_000007" -> Family.IGNITION
        "9hdmb_beso_000003" -> Family.POWER
        "9hdscatcosc_500k_1" -> Family.TACHO
        // FM7, FE, FL and Scania ELC/ICL. A single level sensor cannot locate left vs right.
        "9hdscaicl2_1",
        "9hdscaicl2_2",
        "9hdscaicl3_1",
        "9hdscaicld1_1" -> Family.DASH
        "9hdscabussmselc3_1",
        "9hdscasms_elc4fulluft_1",
        "9hdscasms_elc4fulluft_500k_1",
        "9hdscasmselc3helluft_1",
        "9hdscasmselc3helluft_2",
        "9hdscasms_elc4fulluft_2",
        "9hdvolvo_air_fm7_full_air_4x2",
        "9hdvolvo_air_fm7_full_air_6x2",
        "9hdvolvo_air_fm7_full_air_6x4",
        "9hdvolvo_fe_full_air",
        "9hdvolvo_fe_full_air_crossover",
        "9hdvolvo_fe_full_bogie_air",
        "9hdvolvo_fe_full_bogie_air_crossover",
        "9hdvolvo_fl_full_air" -> Family.SUSPENSION
        "9hdscasms_elc4halvluft_1",
        "9hdscasmselc3halvluft_1",
        "9hdvolvo_air_fm7_rear_4x2_tractor",
        "9hdvolvo_air_fm7_rear_air_4x2_rigid",
        "9hdvolvo_air_fm7_rear_air_6x2",
        "9hdvolvo_air_fm7_rear_air_6x4",
        "9hdvolvo_fe_rear_air_2sensor",
        "9hdvolvo_fe_rear_air_2sensor_crossover",
        "9hdvolvo_fe_rear_bogie_air",
        "9hdvolvo_fe_rear_bogie_air_crossover",
        "9hdmb_clcr_000107", "9hdvolvo_fl_rear_air_2sensor" -> Family.REAR
        "9hdvolvo_fe_rear_air_1sensor",
        "9hdvolvo_fe_rear_air_1sensor_crossover",
        "9hdvolvo_fl_rear_air_1sensor" -> Family.SINGLE_REAR
        // Exact Scan.mdb profile names. Rear-only and sensorless builds have narrower scopes.
        "8hdmb_bus_clcs_city",
        "8hdmb_clcs_1",
        "8hdmb_clcs_2",
        "9hdmanecas2wabco_tgx_1",
        "9hdmanecas2wabco_tgxcan_1",
        "9hdren_ecs3_1",
        "9hdren_ecs3_2",
        "9hdren_ecs3_3",
        "9hdren_ecs3_4",
        "9hdren_ecs3_5",
        "9hdvolvo_ecs2_4x2_full",
        "9hdvolvo_ecs2_6x2_full_pusher",
        "9hdvolvo_ecs2_6x2_full_tag_rigid",
        "9hdvolvo_ecs2_6x4_full",
        "9hdvolvo_ecs3_4x2_full",
        "9hdvolvo_ecs3_4x2_full_ind",
        "9hdvolvo_ecs3_6x2_full_pusher",
        "9hdvolvo_ecs3_6x2_full_pusher_ind",
        "9hdvolvo_ecs3_6x2_full_tag_rigid",
        "9hdvolvo_ecs3_6x2_full_tag_rigid_ind",
        "9hdvolvo_ecs3_6x2_full_tag_tractor",
        "9hdvolvo_ecs3_6x2_full_tag_tractor_ind",
        "9hdvolvo_ecs3_6x4_full",
        "9hdvolvo_ecs3_6x4_full_ind",
        "9hdvolvo_ecs3_8x4_tridem_full",
        "9hdvolvobus_ecsgen2_4x2",
        "9hdvolvobus_ecsgen2_5_kanals_led",
        "9hdvolvobus_ecsgen2_6_kanals_led",
        "9hdvolvobus_ecsgen2_6x2",
        "9hdvolvobus_ecsgen2_b7_4x2",
        "9hdvolvobus_ecsgen2_b7_5kanals_led",
        "9hdvolvobus_ecsgen2_b7_6kanals_led",
        "9hdvolvobus_ecsgen2_dubbelled",
        "9hdvolvobus_mid150_b8r_6x2_crossover",
        "9hdvolvobus_mid150_ecsgen3_b12_4x2",
        "9hdvolvobus_mid150_ecsgen3_b12_5kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b12_6kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b12_6x2",
        "9hdvolvobus_mid150_ecsgen3_b7_4x2",
        "9hdvolvobus_mid150_ecsgen3_b7_5kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b7_6kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b8r_4x2_crossover",
        "9hdvolvobus_mid150_ecsgen3_b9_5kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b9_6kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b9l_5kanals_led",
        "9hdvolvobus_mid150_ecsgen3_b9r_4x2",
        "9hdvolvobus_mid150_ecsgen3_b9r_6x2",
        "9hdvolvobus_mid150_ecsgen3_dubbelled",
        "9hdvolvomid150_pid" -> Family.SUSPENSION
        "8hdmb_icuc_1",
        "8hdrenault_ic_1",
        "8hdvolvo_ic_1",
        "9hdmaninst_highline_tgx_1",
        "9hdmb_ic_00030b",
        "9hdmb_icuc_000017",
        "9hdmb_icuc_all",
        "9hdren_mid140_1",
        "9hdren_mid140_10",
        "9hdren_mid140_11",
        "9hdren_mid140_12",
        "9hdren_mid140_13",
        "9hdren_mid140_14",
        "9hdren_mid140_2",
        "9hdren_mid140_3",
        "9hdren_mid140_4",
        "9hdren_mid140_5",
        "9hdren_mid140_6",
        "9hdren_mid140_7",
        "9hdren_mid140_8",
        "9hdren_mid140_9",
        "9hdvolvo_inst_98_1",
        "9hdvolvo_inst_high_1",
        "9hdvolvo_inst_high_fh_v37_05",
        "9hdvolvo_instrument_fefl3",
        "9hdvolvo_instrument_fl_fe_1",
        "9hdvolvo_instrument_fl_fe_2",
        "9hdvolvo_instrument_fl_fe_3",
        "9hdvolvo_instrument_fl_fe_4",
        "9hdvolvobus_mid140_instrument_1",
        "9hdvolvobus_mid140_instrument_v37_05",
        "9hdvolvobus_mid234_instrument_1" -> Family.DASH
        "8hdmbbus_hvac_1",
        "8hdrenault_ccm_1",
        "8hdvolvo_ccm_1",
        "9hdmanbhtc_tgx_1",
        "9hdmb_hvac_02000d",
        "9hdmb_hvac_all",
        "9hdmbbus_hvace_1",
        "9hdscaclimateacc1_1",
        "9hdscaclimateacc3_1" -> Family.CLIMATE
        "9hdvolvo_ecs2_4x2_rear_air_rigid",
        "9hdvolvo_ecs2_4x2_rear_air_tractor",
        "9hdvolvo_ecs2_6x2_rear_air_pusher",
        "9hdvolvo_ecs2_6x2_rear_air_tag_rigid",
        "9hdvolvo_ecs2_6x4_rear_air",
        "9hdvolvo_ecs2_8x2_rear_air",
        "9hdvolvo_ecs2_8x4_rear_air",
        "9hdvolvo_ecs2_8x4tri_rear_air",
        "9hdvolvo_ecs3_4x2_rear_air_rigid",
        "9hdvolvo_ecs3_4x2_rear_air_rigid_ind",
        "9hdvolvo_ecs3_4x2_rear_air_tractor",
        "9hdvolvo_ecs3_4x2_rear_air_tractor_ind",
        "9hdvolvo_ecs3_6x2_rear_air_pusher",
        "9hdvolvo_ecs3_6x2_rear_air_pusher_ind",
        "9hdvolvo_ecs3_6x2_rear_air_tag_rigid",
        "9hdvolvo_ecs3_6x2_rear_air_tag_rigid_ind",
        "9hdvolvo_ecs3_6x2_rear_air_tag_tractor",
        "9hdvolvo_ecs3_6x2_rear_air_tag_tractor_ind",
        "9hdvolvo_ecs3_6x4_rear_air",
        "9hdvolvo_ecs3_6x4_rear_air_ind",
        "9hdvolvo_ecs3_8x2_rear_air",
        "9hdvolvo_ecs3_8x2_rear_air_ind",
        "9hdvolvo_ecs3_8x4_rear_air",
        "9hdvolvo_ecs3_8x4_rear_air_ind",
        "9hdvolvo_ecs3_8x4_tridem_rear_air",
        "9hdvolvo_ecs3_8x4_tridem_rear_air_ind" -> Family.REAR
        "9hdvolvobus_ecsgen2_b9_4x2_utan_tryckgivare",
        "9hdvolvobus_ecsgen2_b9_6x2_utan_tryckgivare",
        "9hdvolvobus_mid150_ecsgen3_b9_4x2_utan_tryckgivare",
        "9hdvolvobus_mid150_ecsgen3_b9_6x2_utan_tryckgivare" -> Family.NO_PRESSURE
        // Scan.mdb sections 049, 050, 051, 061, 062, 111 and 120.
        "8hdmb_tco_1", "9hdmb_tco_000206", "9hdmb_tco_all", "9hdrenault_tacho_1",
        "9hdrenaultmid220", "9hdvolvo_tacho_1", "9hdvolvobus_mid220_tachograph_1",
        "9hdvolvomid220_fe_fl", "9hdvolvomid220_pid" -> Family.TACHO
        "9hdrenaultmid223", "9hdvolvobus_mid223_gearchanging_1",
        "9hdvolvomid223_obd_1", "9hdvolvomid223_pid" -> Family.SHIFT
        "9hdrenaultmid179", "9hdvolvobus_mid179_fmsgateway_1",
        "9hdvolvomid179_fe_fl", "9hdvolvomid179_pid" -> Family.FMS
        "9hdrenaultmid146", "9hdvolvomid146_pid" -> Family.CLIMATE
        // Autocom 5849 (OCS manifold) and 5168 (RDF radar). Topic links only.
        "8hdscaocs_euro6_500k_1","9hdscaocs_euro6_1" -> Family.INTAKE
        "8hdmb_rdf_1" -> Family.RADAR
        "8hdmanlgs_euro6_1","9hdmanlgs_can_1" -> Family.LANE
        "8hdmb_sas_1","9hdmb_sas_000002" -> Family.STEERING
        "8hdmb_psm_1",
        "9hdmanksm_1",
        "9hdmb_psm_020008",
        "9hdrenault_bbm_1",
        "9hdrenaultmid249",
        "9hdsca_bwe_bci2_1",
        "9hdscabwebci1_1",
        "9hdscabws1_1",
        "9hdvolvo_bbm_1",
        "9hdvolvobus_mid249_bodymodule_1",
        "9hdvolvomid249_fe_fl",
        "9hdvolvomid249_pid" -> Family.PTO
        "9hdrenaultmid166", "9hdvolvomid166_pid" -> Family.TIRE
        "9hdrenaultmid219", "9hdvolvomid219_pid" -> Family.RADAR
        "8hdmb_tpm_1","9hdmantpm_1","9hdvolvo_tpm_1" -> Family.TIRE
        "8hdvolvo_fls_1","8hdrenault_fls_1","9hdscadis2_1","9hdscadis2_2","9hdscadis2_500k_1" -> Family.RADAR
        "8hdvolvo_lpos_1","8hdvolvo_lpos_bus","8hdrenault_lpos_1",
        "9hdscaflc1_1","9hdscaflc1_500k_1","8hdmb_mpc_1" -> Family.LANE
        "8hdscavis_1",
        "9hdvolvomid216_fe_fl","9hdvolvomid216_pid","9hdvolvobus_mid216_lightning_1",
        "9hdsca_cuv3_1", "9hdrenaultmid216" -> Family.LIGHT
        "9hdmanintarder", "9hdman_it3_1" -> Family.OIL_RET
        "9hdmanpritarder_1", "9hdscagmsret_1", "9hdscagmsret_opc5_1",
        "9hdmb_rcm_00000e", "9hdmb_rcm_000014",
        "9hdvolvobus_mid222_retarder_1", "9hdvolvobus_retarder_at2412c_1", "9hdvolvomid222_pid" -> Family.RETARDER
        "9hdvolvomid144_fe_fl", "9hdvolvomid144_nr2", "9hdrenaultmid144" -> Family.VEHICLE
        "9hdren_mid185_1" -> Family.AIR
        "9hdscaoc9_euro6_1", "9hdscaoc9_euro6_2" -> Family.ENGINE
        else -> if ("dtc" in name.split('_')) null else rules.firstOrNull { it.second.containsMatchIn(name) }?.first
    }


    // A group can carry fields for unrelated systems.
    private fun applies(family: Family, field: MiniJ1939Signal): Boolean {
        if (field.pgn !in family.groups) return false
        return when {
            family == Family.STEERING || family == Family.ASSIST -> field.spn in setOf(1807,1811,1812)
            family == Family.ADAS && field.pgn==61449 -> field.spn in setOf(1808,1809,1810)
            family == Family.KEYS -> field.spn in setOf(596,599,600,601,602,1633)
            family == Family.PPC -> field.spn in setOf(84,86,527,595)
            family == Family.PTO && field.pgn==65265 -> field.spn==976
            family == Family.PARK -> field.spn in setOf(70,619,3807)
            family == Family.START -> field.spn == 1675
            family == Family.IGNITION -> field.spn in setOf(158,168,1675)
            family == Family.DISPLAY -> field.spn==2878
            family == Family.TIMER -> field.spn in setOf(1677,1678,1679,1680)
            family == Family.AIR_HEAT -> field.spn in setOf(1688,1689,1677,1678,1680)
            family == Family.INTAKE -> field.spn==3563 || field.spn==102
            family == Family.FMS -> field.spn in setOf(190,917,84,247)
            family == Family.SHIFT -> field.spn == 523 || field.spn == 524
            family == Family.DASH -> field.spn in setOf(917,918,244,245,84,96,38)
            family == Family.CLIMATE -> field.spn == 170 || field.spn == 171
            family == Family.SINGLE_REAR -> field.spn == 1754 || field.spn == 1736
            family == Family.REAR -> field.spn in setOf(1727,1728,1724,1723,1754,1736)
            field.pgn == 65276 -> (field.spn == 95) == (family == Family.ENGINE)
            family == Family.BRAKE && field.pgn == 65265 -> field.spn in setOf(597,70,84,3807)
            else -> true
        }
    }

    // Use the entire reference, independent of the current text/frame/SPN filter.
    fun commonFields(protocols: Collection<String>): String {
        val families = protocols.map { classify(it) ?: return "" }.distinct()
        if (families.isEmpty()) return ""
        val fields = MiniJ1939Parameters.signals.filter { field ->
            families.all { applies(it, field) }
        }
        return fields.groupBy { it.pgn }.toSortedMap().entries.joinToString("\n") { (group, signals) ->
            val ids = signals.map { it.spn }.toMutableSet()
            if (group == 61444 && 513 in ids) ids.add(4154)
            "PGN $group · SPN " + ids.sorted().joinToString()
        }
    }

    fun accepts(protocol: String, hd: Boolean): Boolean {
        if (error != null) return false
        if (fit!=null) return hd && protocol.equals(fit.protocol,true)
        if (partInfo!=null) return hd && protocol.equals("9hdmantuer_trw_tgx_1",true)
        if (!detailed && requested == null) return true
        if (!hd) return false
        val name = protocol.lowercase(Locale.ROOT)
        if(requested=="bus" || requested=="supplier" || requested=="hdname") return !detailed && HdScanScope.matches(name,requested)
        if (requested=="autocom")return !detailed && HdAutocomReference.documented(name)
        if (requested=="paired" || requested=="unpaired")return !detailed && HdAutocomReference.pending(name,requested=="paired")
        if (requested == "related") return !detailed && HdProfileNeighbours.contains(name)
        if (requested == "identified") return !detailed && name in identifiedOnly
        val family = classify(protocol)
        if (requested != null && (family?.key ?: "unknown") != requested) return false
        return !detailed || (family != null && selected.any { applies(family,it) })
    }

    private val descriptions = mutableMapOf<Family, String>()
    fun describe(protocol: String): String {
        if ("dtc" in protocol.lowercase(Locale.ROOT).split('_')) return "\nПрофиль ошибок DTC · показания не привязаны." + HdScanScope.describe(protocol.lowercase(Locale.ROOT))
        val name=protocol.lowercase(Locale.ROOT)
        if(fit!=null) return if(name==fit.protocol) "\n"+fit.report else ""
        val related = HdScanScope.describe(name) + HdProfileNeighbours.describe(name) + HdAutocomReference.describe(name) + HdMeasuredScale.source(name) +
            (if(name=="9hdmantuer_trw_tgx_1" && partInfo!=null) "\n$partInfo" else "")
        identifiedOnly[name]?.let { return "\n$it · справочно по профилю. Формула не установлена." + related }
        if (name == "8hdman_mms_1") return "\nMMS · ID 4C. Для расшифровки нужны модель блока и идентификатор ПО." + related
        val family = classify(protocol) ?: return "\nБлок не определён по профилю. Автопривязка отключена." + related
        val note=if(name=="9hdvolvomid219_pid" || name=="9hdrenaultmid219")
            "\nВ таблицах Volvo FM есть расхождение для MID 219. Здесь показан вариант ACC. Сверьте идентификацию ЭБУ." else ""
        val scope = when (name) {
            "9hdmb_bm01_000500",
            "9hdmb_bm02_000500",
            "9hdmb_bm03_000500",
            "9hdmb_bm04_000500",
            "9hdmb_bm05_000500",
            "9hdmb_bm06_000500",
            "9hdmb_bm07_000500",
            "9hdmb_bm08_000500",
            "9hdmb_bm13_000500",
            "9hdmb_bm14_000500",
            "9hdmb_bm15_000500",
            "9hdmb_bm16_000500" -> "\nМодуль ${name.split('_')[1].uppercase(Locale.ROOT)} · индивидуальный заряд неизвестен."
            "9hdmb_vccu_000008" -> "\nVCCU · заряд батареи не определяет состояние зарядной станции."
            "8hdvolvobus_hpcu_1" -> "\nVolvo HPCU · сетевые данные гибридной установки."
            "9hdsca_bmu5_1" -> "\nScania BMU5 · сетевые данные тяговой батареи."
            "9hdman_rom_1", "8hdman_rom2_1" -> "\nMAN ROM / ROM2 · только справка по переднему радару."
            "9hdscaa5_1" -> "\nScania A5 · справочно по автоматической коробке Allison."
            "8hdmbskrzhe" -> "\nZHE · справочно для жидкостного отопителя, без подтверждения формата K-line."
            "9hdmb_tp_all", "9hdmb_tp_000002" -> "\nTP · телематическая платформа Mercedes."
            "9hdrenaultmid146", "9hdrenaultmid166", "9hdrenaultmid219" ->
                "\nСправочные сигналы J1939 по назначению MID. Формат ответа Renault не подтверждён."
            else -> ""
        }
        return related + scope + note + descriptions.getOrPut(family) {
            buildString {
                append("\n${family.label} · block=${family.key}")
                if (family == Family.ADAS) append("\nКосвенные данные сети при наличии оборудования. Источник кадра и поддержка функций конкретным блоком не подтверждены.")
                if (family == Family.START) append("\nКосвенный признак от двигателя. Только код 7 указывает на запрет запуска иммобилайзером. Остальные коды не определяют его состояние.")
                if (family == Family.IGNITION || family == Family.POWER) append("\nКосвенные данные бортовой сети. Напряжение не определяет положение ключа или выключателя АКБ.")
                if (family == Family.GAS) append("\nДавление у дозирующего клапана не равно давлению в баллоне. Не применять пороги T140.")
                if (family == Family.KEYS) append("\nКосвенные данные сети. Расположение кнопок на руле и формат ответа MID 250 не подтверждены.")
                if (family == Family.PPC) append("\nКосвенные данные обычного круиз-контроля. Активность прогнозирующего режима не определяется.")
                if (family == Family.DOSING) append("\nАвтоком 4186 · объём по замеру в мл. Справочные сигналы J1939 в г/ч не заменяют замер. Формат ответа NONOX не подтверждён.")
                if (family == Family.EXHAUST || family == Family.DOSING) append("\nПодача и задание передаются разными кадрами. Сверьте номер системы и время. Вторая система только при наличии.")
                if (family == Family.PARK) append("\nВыключатель и исполнительный механизм передают отдельные состояния.")
                if (family == Family.AWD) append("\nБлокировка дифференциала сама по себе не подтверждает включение полного привода.")
                if (family == Family.AXLE) append("\nУгол внутреннего колеса. Сверьте позицию оси по SPN 2928, ось не определяется по имени ЭБУ.")
                if (family == Family.SERVICE) append("\nОтрицательный остаток означает просрочку. Для каждого показателя свой код компонента. Только одиночный кадр, без сброса.")
                if (family == Family.TIMER) append("\nКосвенные данные отопителя. Время таймера и факт срабатывания по расписанию неизвестны.")
                if (family == Family.SRS) append("\nСетевые данные J1939. Формат ответа ЭБУ не подтверждён. Положение переключателя не определяет исправность подушки. Для SPN 4964 коды 4–7 не интерпретируются.")
                if (family == Family.DISPLAY || family == Family.PANEL) append("\nКосвенные данные сети. Источник сигнала и поддержка конкретной панелью неизвестны.")
                if (family == Family.LIGHT || family == Family.PANEL || family == Family.DISPLAY) append("\nOEL и OWW показывают выбор водителя. Фактическое состояние ламп отдельно в PGN 65088. SPN 2878 не измеряет яркость экрана.")
                if (family == Family.IO) append("\nСправка J1939 · поддержка ЭБУ не подтверждена. Номер канала не задаёт пин или функцию. Для AUXIO2–4 сверяйте SA и DA. Масштаб АЦП зависит от конфигурации.")
                if (family == Family.JOINT) append("\nACTL · положительный угол вправо, отрицательный влево. Формат ответа ATC не подтверждён.")
                if (family == Family.DOORS) append("\nНомера дверей в общем кадре DC2 не задают адрес или номер блока DCM.")
                if (family == Family.PACK) append("\nКосвенные данные всей системы. Источник и формат ответа блока не подтверждены.")
                if (family == Family.ASSIST) append("\nКосвенные данные с рулевого колеса. По ним нельзя определить усилие насоса или угол колёс оси.")
                if (family == Family.ENERGY) append("\nОценка для всей машины. Не заряд отдельного модуля BM.")
                if (family == Family.NAV) append("\nНавигационные данные из записи могут содержать координаты машины.")
                if (!detailed) {
                    append("\nСправочно J1939 · PGN " + family.groups.sorted().joinToString())
                    selected.firstOrNull { applies(family,it) }?.let {
                        append("\nПоиск формулы · spn=${it.spn} или pgn=${it.pgn}")
                    }
                } else {
                    append("\nСправочные формулы J1939. Совместимость с ЭБУ не подтверждена.")
                    observed?.let { append("\nКадр · SA 0x" + it.source.toString(16).uppercase().padStart(2,'0') + it.tireLabel + it.axleLabel + it.destinationLabel) }
                    for (field in selected.filter { applies(family,it) }) {
                        val meta = metadata[field.channel]
                        val unit = meta?.third.orEmpty()
                        append("\nPGN ${field.pgn} · SPN ${field.spn} · ${meta?.first ?: field.channel} · ${meta?.second.orEmpty()}")
                        append("\nБайт ${field.offset + 1}")
                        if (field.length > 1) append("–${field.offset + field.length} LE")
                        if (field.bitMask in listOf(3L,7L,15L,31L,63L)) append(" · сдвиг ${field.bitShift}, маска ${field.bitMask}")
                        append(" · raw ≤ ${field.maxRaw} · raw × ${field.scale}")
                        if (field.bias != 0.0) append(" + (${field.bias})")
                        append(" $unit")
                        if(spn!=null || pgn!=null) append(HdAutocomSlots.describe(field.spn))
                        if(field.spn==1675) append(" · 0 нет запроса, 1–2 пуск, 3 завершён, 4–8 запрет, 7 иммобилайзер, 12 неизвестная причина. 9–11 исключены.")
                        if(field.spn==927) append(" · старшая тетрада — позиция спереди, младшая — слева, отсчёт с 0. F исключено.")
                        if(field.spn==2928) append(" · ось = (B3 >> 4) + 1, позиция = (B3 & 15) + 1, F исключено")
                        if(field.spn==2923) append(" · 0 неактивна, 1 активна, 2 центр, 3 центр из-за ошибки, 4 отключена из-за ошибки, 5 спецрежим")
                        if(field.spn==1677) append(" · 0 выключен, 1 отключён по ADR, 2 экономичный, 3 обычный")
                        if(field.spn==584) append(" · широта от −90 до 90°")
                        if(field.spn==585) append(" · долгота от −180 до 180°")
                        if(field.pgn==64933) append(" · 0 нет, 1 да, 2 ошибка, 3 нет данных")
                        if(field.spn==929) append(" · ось = (B1 >> 4) + 1, позиция = (B1 & 15) + 1, F исключено")
                        if(field.spn==5464) append(if(field.pgn==64695) " · Bus FMS 05, только 0–100 %" else " · SAE J1939-71 2011, только 0–100 %")
                        if(field.spn==1811) append(" · рабочий интервал от −10 до +10, начало отсчёта зависит от SPN 1812")
                        if(field.spn==1812) append(" · 0 относительный, 1 абсолютный")
                        if(field.spn==3785 || field.spn==3795 || (field.pgn==64881 && selected.count { it.pgn==64881 }==1))
                            append(" · 0 норма, 1 не работает, 2 чрезмерный ход, 3 подклинивание, 4–5 резерв, 6 ошибка датчика, 7 нет данных. Номер оси не идентифицирует прицеп.")
                        when(field.spn){
                            4332,4349,4385,4402 -> append(" · 0 сон, 1 подготовка, 2 дозирование, 3 ожидается ошибка, 5 защита от нагрева, 6 размораживание, 7 останов, 8 диагностика, 9 тест с подачей, 10 тест без подачи, 14 ошибка. 4 и 11–13 резерв.")
                            4340,4342,4344,4346,4393,4395,4397,4399 -> append(" · 0 выключен, 1 включён, 2 ошибка")
                        }
                        if(field.spn==1836) append(" · 0 данные есть, ABS не активна, 1 регулирует. При отсутствии данных состояние неизвестно.")
                        if(field.spn==1792) append(" · команда индикатору, не подтверждает наличие кода ошибки")
                        if(field.spn==1481) append(" · адрес управляющего устройства может отличаться от отправителя кадра")
                        when(field.spn){
                            2872 -> append(" · 0 выкл., 1 габариты, 2 фары, 3 оба, 8 задержка, 14 ошибка")
                            2873 -> append(" · 0 выкл., 1–4 комбинация, 14 ошибка")
                            2876 -> append(" · 0 выкл., 1 налево, 2 направо, 14 ошибка")
                        }
                        val states=when(field.spn){
                            in 701..716 -> listOf("выкл.","вкл.","ошибка")
                            in 3840..3935 -> listOf("выкл.","вкл.","ошибка или не используется")
                            2874 -> listOf("ближний","дальний","ошибка")
                            2875 -> listOf("выкл.","мигание","ошибка")
                            in 2863..2865 -> listOf("выкл.","низкая","средняя","высокая","пауза 1","пауза 2","по датчику")
                            in 2866..2868 -> listOf("выкл.","низкая","средняя","высокая")
                            in 4952..4961 -> "открыт|закрыт|ошибка датчика".split('|')
                            4962 -> "активирована|отключена|ошибка переключателя".split('|')
                            4963 -> "пусто|ребёнок|взрослый малой комплекции|взрослый|взрослый крупной комплекции||ошибка классификации".split('|')
                            4964 -> "пусто|ребёнок|взрослый малой комплекции|взрослый".split('|')
                            in 4965..4972 -> "пусто|занято|ошибка классификации".split('|')
                            else -> emptyList<String>()
                        }
                        if(states.isNotEmpty()) append(states.mapIndexedNotNull { i,v -> if(v.isEmpty()) null else "$i $v" }.joinToString(", "," · "))
                        if(field.spn==527) append(" · 0 выкл., 1 удержание, 2 ускорение, 3 замедление, 4 возобновление, 5 установка, 6 управление педалью")
                        if(field.spn==976) append(" · 0 выкл., 1–2 удержание, 3–4 ожидание, 5 установка, 6 замедление, 7 возврат, 8 ускорение, 9 педаль, 10–17 программы 1–8, 18–19 память 1–2")
                        if(field.spn==3807) append(" · только запрос, положение тормоза неизвестно")
                        if(field.spn==1589) append(" · 1 самая большая дистанция, 5 самая малая. Это ступень настройки, не метры.")
                        if(field.spn==1590) append(" · 0 выключен, 1 скорость, 2 дистанция, 3 обгон, 4 удержание, 5 завершение, 6 отключён или ошибка")
                        if(field.spn==1587) append(" · при B1=FF цель не обнаружена")
                        if (field.pgn==65088) append(" · 0 выкл., 1 вкл., 2 неисправность, 3 нет данных")
                        if (field.noxReady) append(" · требуется готовность NOx")
                        observed?.let { append("\nВ кадре · " + (it.values[field.channel]?.let { n -> if(states.isNotEmpty()) states[n.toInt()] else if(field.pgn==64881) when(n.toInt()){0->"норма";1->"не работает";2->"чрезмерный ход";3->"подклинивание";6->"ошибка датчика";else->"нет данных"} else "$n $unit" } ?: "недоступно")) }
                        if (field.spn == 513) {
                            append("\nSPN 4154 · B1 >> 4, только 0–7 · прибавить n × 0,125 % к SPN 513")
                            observed?.let { append("\nУточнённый момент · " + (it.preciseTorque?.let { n -> "$n %" } ?: "недоступно")) }
                        }
                    }
                    val fields = selected.filter { applies(family,it) }
                    for (calc in HdDerivedFields.all) {
                        if (fields.none { it.pgn == calc.pgn && it.spn in calc.inputs }) continue
                        if (!calc.inputs.all { id -> MiniJ1939Parameters.signals.any { it.pgn == calc.pgn && it.spn == id && applies(family,it) } }) continue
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
