package ru.traksos.minidiagnostic

// Fixed opt-in J1939 PGNs. Contextual replies do not contain a full CAN identifier.
internal enum class ExtraSnapshot(val title:String, val keys:List<Int>, val catalogFields:Boolean=false) {
    SCANIA("Scania EMS S8 · эксперимент",listOf(0xFF86,0xFF87,0xFF81)),
    ENGINE("Mercedes / Scania · двигатель J1939",listOf(61444,65262,65263,65270,65271)),
    STANDARD("Mercedes · стандарт J1939",listOf(65271,65253,65269)),
    FUEL("Топливо · расход и счётчики",listOf(65266,65257,65276)),
    INJECTION("Топливо · давление и фильтры",listOf(65243,65130)),
    INTAKE("Двигатель · нагрузка и наддув",listOf(61443,65270,64976)),
    FUEL_AIR_SERIES("Топливо и воздух · до 5 циклов",listOf(65266,65270)),
    GEAR("КПП · скорости валов и масло",listOf(61442,61445,65272)),
    BRAKE("Тормоза · воздух и педаль",listOf(65198,61441)),
    DRIVE("Движение · пробег и концевики",listOf(65248,65265)),
    SCR("Выхлоп · AdBlue, DPF и SCR",listOf(65110,64891,64946,64830)),
    NOX("Выхлоп · датчики NOx",listOf(61454,61455)),
    POWER("Питание J1939 · АКБ и вход после замка",listOf(65271)),
    SUSPENSION("Пневмоподвеска · давление и уровень",listOf(65112,65113,65114),true),
    WHEELS("Скорости колёс и осей",listOf(65215),true),
    LININGS("Тормоза · накладки и ход штоков",listOf(65196,64881,65274),true),
    TIRES("Шины · давление и температура",listOf(65268),true),
    RETARDER("Ретардер · момент и масло",listOf(61440,65275),true),
    STEER("Рулевое управление и оси",listOf(61449,61451),true),
    LOCKS("Блокировки трансмиссии",listOf(61446),true),
    PTO("Отбор мощности",listOf(65264),true),
    TACHO("Тахограф и точный пробег",listOf(65132,65217),true),
    SERVICE("Сервисные интервалы",listOf(65216),true),
    HEATER("Отопитель",listOf(65133),true),
    LIGHTS("Наружное освещение",listOf(65088),true),
    DOORS("Двери и замки",listOf(64933),true),
    BODY("Кузовное оборудование",listOf(64972,64973,65241),true),
    ASSIST("Дистанция и полоса движения",listOf(65135,61447),true),
    PASSIVE("Пассивная безопасность · состояния",listOf(64790,64791),true),
    GAS("Газовая система",listOf(65163),true),
    TRACTION("Электротяга · заряд и запас хода",listOf(64617,64695,64746),true),
    DOSING1("Дозирование SCR · контур 1",listOf(61475,61476,64833),true),
    DOSING2("Дозирование SCR · контур 2",listOf(61478,61479,64827),true),
    JOINT("Угол сочленения автобуса",listOf(65192),true),
    COURSE("Курс и скорость навигации",listOf(65256),true),
    COMMON("Общий снимок J1939 · двигатель и питание",listOf(61444,65262,65263,65271)),
    IDENTITY("Идентификация ЭБУ J1939 · эксперимент",listOf(64965,65259,65242,CdpJ1939Identity.NAME_PGN)),
    CALIBRATION("Калибровки ЭБУ · ID и CVN J1939",listOf(54016)),
    READINESS("Готовность диагностики J1939",listOf(65230,49408,64952)),
    OBD_FAULTS("Ошибки OBD · ожидающие, постоянные и стоп-кадры DM4",
        listOf(65231,65236,64949,64898,64896,MiniJ1939Freeze.DM4)),
    FULL("Стандартный проход J1939 · 27 групп",
        listOf(COMMON,GEAR,BRAKE,DRIVE,FUEL,INJECTION,INTAKE,SCR,NOX,STANDARD)
            .flatMap { it.keys }.distinct()),
    EXTENDED("Расширенный проход J1939 · 66 групп",
        (FULL.keys+listOf(SUSPENSION,WHEELS,LININGS,TIRES,RETARDER,STEER,LOCKS,PTO,TACHO,
            SERVICE,HEATER,LIGHTS,DOORS,BODY,ASSIST,PASSIVE,GAS,TRACTION,DOSING1,DOSING2,
            JOINT,COURSE).flatMap { it.keys }).distinct());

    val sweep get()=this==FULL || this==EXTENDED

    val requiresEngineSource get()=this==SCANIA || this==ENGINE
    val pairedSeries get()=this==FUEL_AIR_SERIES
    val shortProfile get()=pairedSeries || requiresEngineSource || this==POWER || this==COMMON || sweep ||
        this==IDENTITY || this==CALIBRATION || this==READINESS || this==OBD_FAULTS
    fun request(pgn:Int):String {
        require(pgn in keys)
        return "*608V00_"+pgn.toString(16).uppercase().chunked(2).joinToString("_")
    }
    fun permits(cmd:String)=keys.any{request(it)==cmd}

    fun decode(pgn:Int,raw:String,sources:Set<Int>, group:FullJ1939Snapshot.Group?=null,
        onObservations:(List<MiniJ1939Observation>)->Unit = {}):List<String>? {
        if(pgn !in keys || raw.length !in 1..16384 || raw.any{it.code !in 32..126}) return null
        if(this==EXTENDED) {
            val decoder=if(pgn in FULL.keys) FULL else entries.singleOrNull { it.catalogFields && pgn in it.keys } ?: return null
            return decoder.decode(pgn,raw,sources,group,onObservations)
        }
        if(this==IDENTITY) return CdpJ1939Identity.decode(pgn,raw,sources)
        if(this==CALIBRATION || this==READINESS) return CdpJ1939DiagnosticInfo.decode(pgn,raw,sources)
        if(this==OBD_FAULTS) return CdpJ1939EmissionInfo.decode(pgn,raw,sources)
        val parts=raw.split('&')
        if(parts.size>64) return null
        val rows=mutableListOf<String>()
        val observations=mutableListOf<MiniJ1939Observation>()
        val seen=mutableSetOf<Int>()
        val ignored=mutableListOf<String>()
        var missing=0
        for(segment in parts){
            val part=segment.trim()
            if(part=="#"){missing++;continue}
            val f=part.removeSuffix("#").trimEnd().split(Regex(" +"))
            if(f.size!=9 || f.any{!it.matches(Regex("[A-Fa-f0-9]{2}"))})return null
            val source=f.first().toInt(16)
            if(source>253 || !seen.add(source))return null
            if(source !in sources || (requiresEngineSource && source!=0)){ignored.add(f.first());continue}
            val hex=f.drop(1).joinToString(" ").uppercase()
            val label="PGN "+pgn+" · SA "+f.first()+" · "
            if(this==ENGINE){
                rows.addAll(EngineUnits.decode(pgn,f.drop(1).map{it.toInt(16)}).map{label+it})
            }else if(this==SCANIA){
                val id=when(pgn){0xFF86->"18FF8600";0xFF87->"18FF8700";else->"0CFF8100"}
                val result=BrandParameterCalc.decode("EMS S8 · "+id,hex)
                rows.add(label+result.replace("\n"," · "))
            }else{
                val bytes=f.drop(1).map{it.toInt(16).toByte()}.toByteArray()
                val obs=MiniJ1939Parameters.decode((pgn shl 8) or source,true,bytes,source) ?: return null
                observations.add(obs)
                var available=0
                if(catalogFields) {
                    val formatter=java.text.DecimalFormat("0.#######")
                    for(field in MiniJ1939Parameters.signals.filter { it.pgn==pgn }) {
                        val meta=HdSignalBindings.metadata[field.channel]
                        val title=meta?.let { it.first+" · "+it.second } ?: field.channel
                        if(obs.values[field.channel]!=null) available++
                        val value=obs.values[field.channel]?.let { formatter.format(it)+" "+meta?.third.orEmpty() } ?: "недоступно"
                        rows.add(label+"SPN "+field.spn+" · "+title+" · "+value)
                    }
                } else for((id,value) in obs.values){
                    val field=when(id){
                        "rpm"->"Обороты двигателя" to "об/мин"
                        "engine_torque_percent"->"Фактический момент" to "%"
                        "driver_torque_demand"->"Запрос момента водителем" to "%"
                        "start_mode"->"Режим стартера" to "(код)"
                        "coolant"->"Температура охлаждающей жидкости" to "°C"
                        "fuel_temp"->"Температура топлива" to "°C"
                        "oil_temp"->"Температура масла двигателя" to "°C"
                        "turbo_oil_temp"->"Температура масла турбины" to "°C"
                        "intercooler_temp"->"Температура воздуха после охладителя" to "°C"
                        "intercooler_thermostat"->"Открытие термостата охладителя" to "%"
                        "fuel_delivery"->"Давление подачи топлива" to "бар"
                        "engine_oil_level"->"Уровень масла двигателя" to "%"
                        "oil_pressure"->"Давление масла двигателя" to "бар"
                        "battery_potential"->"Напряжение АКБ" to "В"
                        "ecu_voltage"->"Напряжение после замка" to "В"
                        "net_battery_current"->"Ток АКБ со знаком" to "А"
                        "alternator_current"->"Ток генератора" to "А"
                        "charging_voltage"->"Напряжение системы зарядки" to "В"
                        "engine_total_hours"->"Наработка" to "ч"
                        "cab_temperature"->"Воздух в кабине" to "°C"
                        "ambient_air_temp"->"Наружный воздух" to "°C"
                        "barometric"->"Атмосферное давление" to "кПа"
                        "fuel_level_1"->"Уровни топлива · Бак 1" to "%"
                        "fuel_level_2"->"Уровни топлива · Бак 2" to "%"
                        "fuel_economy_instant"->"Топливная экономичность · Мгновенная" to "км/л"
                        "engine_total_revolutions"->"Суммарное число оборотов двигателя · Счётчик" to "об"
                        "engine_trip_fuel"->"Счётчики топлива · За поездку" to "л"
                        "engine_total_fuel"->"Счётчики топлива · Суммарный" to "л"
                        "vehicle_trip_distance"->"Пробег автомобиля · За поездку" to "км"
                        "vehicle_total_distance"->"Пробег автомобиля · Суммарный" to "км"
                        "gearbox_oil_pressure"->"Давление масла КПП · Давление" to "бар"
                        "gearbox_oil_level"->"Уровень масла КПП · Уровень" to "%"
                        "gearbox_filter_delta"->"Перепад на фильтре КПП · Перепад" to "бар"
                        "pedal"->"Положение педали · Педаль акселератора" to "%"
                        "engine_load"->"Нагрузка двигателя · Нагрузка" to "%"
                        "rail_actual"->"Высокий контур · давление в рампе · Фактическое" to "бар"
                        "fuel_filter_delta"->"Перепад на топливном фильтре · Перепад" to "бар"
                        "fuel_pump_intake_abs"->"Вход насоса · абсолютное давление · Абсолютное" to "бар"
                        "fuel_filter_suction_delta"->"Перепад на топливном фильтре · Перепад на стороне всасывания" to "бар"
                        "boost_gauge"->"Наддув · избыточное давление · Фактическое" to "кПа"
                        "manifold_temp"->"Температура во впускном коллекторе · В коллекторе" to "°C"
                        "air_filter_delta"->"Перепад на воздушном фильтре · Перепад" to "кПа"
                        "fuel_rate"->"Расход топлива · Текущий расход" to "л/ч"
                        "manifold_abs"->"Впускной коллектор · абсолютное давление (SPN 3563) · Абсолютное" to "кПа"
                        "brake_switch"->"Концевики педалей · Тормоз" to "0/1"
                        "clutch_switch"->"Концевики педалей · Сцепление" to "0/1"
                        "two_speed_axle"->"Переключатель двухскоростного моста" to "0/1"
                        "cc_pause"->"Пауза круиз-контроля" to "0/1"
                        "park_hold_request"->"Запрошен запрет отпускания стояночного тормоза" to "0/1"
                        "cc_enable"->"Разрешение круиз-контроля" to "0/1"
                        "cc_set"->"Кнопка SET" to "0/1"
                        "cc_coast"->"Кнопка замедления" to "0/1"
                        "cc_resume"->"Кнопка RESUME" to "0/1"
                        "cc_accel"->"Кнопка ускорения" to "0/1"
                        "cc_set_speed"->"Заданная скорость круиз-контроля" to "км/ч"
                        "pto_governor"->"Режим регулятора КОМ" to "код"
                        "cc_state"->"Режим круиз-контроля" to "код"
                        "idle_inc"->"Повышение оборотов холостого хода" to "0/1"
                        "idle_dec"->"Снижение оборотов холостого хода" to "0/1"
                        "engine_test_switch"->"Переключатель режима проверки двигателя" to "0/1"
                        "shutdown_override_switch"->"Переключатель отмены остановки двигателя" to "0/1"
                        "cruise_active"->"Круиз-контроль · состояние · Активен" to "0/1"
                        "parking_brake"->"Стояночный тормоз · Включён" to "0/1"
                        "vehicle_speed"->"Расчётная скорость автомобиля · Скорость" to "км/ч"
                        "ebc1_561"->"ASR регулирует двигатель" to "0/1"
                        "ebc1_562"->"ASR управляет тормозами" to "0/1"
                        "ebc1_563"->"ABS активна" to "0/1"
                        "ebc1_1121"->"Концевик тормоза EBS" to "0/1"
                        "ebc1_575"->"Внедорожный режим ABS · переключатель" to "0/1"
                        "ebc1_576"->"Внедорожный режим ASR · переключатель" to "0/1"
                        "ebc1_577"->"Удержание на подъёме · переключатель" to "0/1"
                        "ebc1_1238"->"Отключение контроля тяги · переключатель" to "0/1"
                        "ebc1_972"->"Блокировка акселератора · переключатель" to "0/1"
                        "ebc1_971"->"Ограничение мощности · переключатель" to "0/1"
                        "ebc1_970"->"Дополнительная остановка двигателя · переключатель" to "0/1"
                        "ebc1_969"->"Разрешение выносной педали · переключатель" to "0/1"
                        "ebc1_1243"->"Полная работоспособность ABS" to "0/1"
                        "ebc1_1439"->"Красная лампа EBS · команда" to "0/1"
                        "ebc1_1438"->"Жёлтая лампа ABS/EBS тягача · команда" to "0/1"
                        "ebc1_1793"->"Индикатор ATC/ASR · команда" to "0/1"
                        "ebc1_2911"->"Остановочный тормоз · переключатель" to "0/1"
                        "ebc1_1836"->"ABS прицепа регулирует тормоза" to "0/1"
                        "ebc1_1792"->"Лампа ABS прицепа на тягаче · команда" to "0/1"
                        "ebc1_973"->"Выбор уровня моторного тормоза" to "%"
                        "ebc1_1481"->"Адрес устройства управления тормозами" to "SA"
                        "brake_pedal"->"Положение тормозной педали · Положение" to "%"
                        "brake_air1"->"Давление в рабочих контурах / ресиверах · Контур 1" to "бар"
                        "brake_air2"->"Давление в рабочих контурах / ресиверах · Контур 2" to "бар"
                        "input_speed"->"Скорости валов · Первичный" to "об/мин"
                        "output_speed"->"Скорости валов · Выходной" to "об/мин"
                        "clutch_slip"->"Проскальзывание сцепления / гидротрансформатора · Проскальзывание" to "%"
                        "gearbox_temp"->"Температура масла КПП · Масло" to "°C"
                        "gear_selected"->"Выбранная передача" to "№"
                        "gear_current"->"Фактическая передача" to "№"
                        "gearbox_ratio"->"Передаточное отношение КПП · Фактическое" to "1"
                        "def_level"->"Уровень AdBlue · Уровень" to "%"
                        "def_temp"->"Температура AdBlue · В баке" to "°C"
                        "dpf_soot"->"Загрузка DPF по расчёту ЭБУ · Сажа" to "%"
                        "dpf_ash"->"Загрузка DPF по расчёту ЭБУ · Зола" to "%"
                        "dpf_delta"->"Перепад давления DPF · Перепад давления" to "кПа"
                        "scr_in_temp"->"Температуры выхлопа · Перед SCR" to "°C"
                        "scr_out_temp"->"Температуры выхлопа · После SCR" to "°C"
                        "at1_nox_in"->"NOx · вход и выход системы нейтрализации · Вход · SPN 3216" to "ppm"
                        "at1_nox_out"->"NOx · вход и выход системы нейтрализации · Выход · SPN 3226" to "ppm"
                        else->continue
                    }
                    if(value!=null) available++
                    val v=if(value==null) "недоступно" else java.text.DecimalFormat("0.###").format(value)+" "+field.second
                    val spn=MiniJ1939Parameters.signals.first{it.pgn==pgn && it.channel==id}.spn
                    rows.add(label+"SPN "+spn+" · "+field.first+" · "+v)
                }
                if((this==COMMON || this==FULL) && pgn==61444){
                    if(obs.torqueFraction!=null) available++
                    val fraction=obs.torqueFraction?.let{java.text.DecimalFormat("0.###").format(it)+" %"} ?: "недоступно"
                    rows.add(label+"SPN 4154 · Дробная часть момента · "+fraction)
                }
                group?.valuesBySource?.put(source,available)
            }
        }
        val hasReadings=rows.isNotEmpty()
        val tag="PGN "+pgn
        if(ignored.isNotEmpty()) rows.add(tag+ (if(rows.isEmpty()) " · нет данных от ожидаемого источника" else "")+" · пропущены SA "+ignored.joinToString(", "))
        if(missing>0) rows.add(tag+" · без ответа × "+missing)
        if((this==POWER || this==COMMON || this==FULL) && pgn==65271 && hasReadings){
            rows.add("Напряжение на входе ЭБУ не определяет положение ключа.")
        }
        // Emit only after validating every segment. A late error or duplicate
        // source must not publish the earlier, apparently valid measurements.
        // Proprietary/custom textual profiles retain their own presentation.
        if(this!=ENGINE && this!=SCANIA) onObservations(observations.toList())
        return rows.ifEmpty{listOf("PGN "+pgn.toString(16).uppercase()+" · нет данных от ожидаемого источника")}
    }
}
