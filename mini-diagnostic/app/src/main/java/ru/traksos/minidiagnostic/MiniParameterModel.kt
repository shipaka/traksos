package ru.traksos.minidiagnostic

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.sin

// Semantic parameter catalogue, not a table of ECU PIDs. Availability and scaling
// must come from an exact, validated ECU profile, never from vehicle brand alone.
internal data class MiniChannel(val id:String,val title:String,val unit:String)
internal data class MiniParameterGraph(val id:String,val title:String,val channels:List<MiniChannel>)
internal data class MiniParameterGroup(val title:String,val graphs:List<MiniParameterGraph>)

internal object MiniParameterCatalog {
    private fun graph(id:String,title:String,unit:String,vararg names:Pair<String,String>)=
        MiniParameterGraph(id,title,names.map{MiniChannel(it.first,it.second,unit)})
    private val engine=listOf(
        MiniParameterGroup("Топливо и воздух — главное",listOf(
            graph("rail","Высокий контур · давление в рампе","бар","rail_target" to "Заданное","rail_actual" to "Фактическое"),
            graph("low_fuel","Низкий контур · подача топлива","бар","fuel_before_filter" to "До фильтра","fuel_after_filter" to "После фильтра","fuel_supply" to "На входе ТНВД"),
            graph("boost","Наддув · абсолютное давление","кПа","boost_target" to "Заданное","boost_actual" to "Фактическое"),
            graph("fuel_delivery","Давление подачи (SPN 94)","бар","fuel_delivery" to "Подача · точка измерения по ЭБУ"),
            graph("fuel_pump_intake_abs","Вход насоса · абсолютное давление","бар","fuel_pump_intake_abs" to "Абсолютное"),
            graph("fuel_filter_delta","Перепад на топливном фильтре","бар","fuel_filter_delta" to "Перепад","fuel_filter_suction_delta" to "Перепад на стороне всасывания"),
            graph("boost_gauge","Наддув · избыточное давление","кПа","boost_gauge" to "Фактическое"),
            graph("manifold_abs","Впускной коллектор · абсолютное давление (SPN 3563)","кПа","manifold_abs" to "Абсолютное"),
            graph("manifold_temp","Температура во впускном коллекторе","°C","manifold_temp" to "В коллекторе"),
            graph("air_filter_delta","Перепад на воздушном фильтре","кПа","air_filter_delta" to "Перепад"),
            graph("fuel_rate","Расход топлива","л/ч","fuel_rate" to "Текущий расход"),
            graph("fuel_levels","Уровни топлива","%","fuel_level_1" to "Бак 1","fuel_level_2" to "Бак 2"),
            graph("fuel_economy","Топливная экономичность","км/л","fuel_economy_instant" to "Мгновенная"),
            graph("fuel_counters","Счётчики топлива","л","engine_trip_fuel" to "За поездку","engine_total_fuel" to "Суммарный"),
            graph("rpm","Обороты двигателя","об/мин","rpm" to "Обороты"),
            graph("air_mass","Массовый расход воздуха","г/с","air_target" to "Заданный","air_actual" to "Фактический"),
            graph("ambient","Атмосферное давление","кПа","barometric" to "Атмосферное"),
            graph("fuel_temp","Температура топлива","°C","fuel_temp" to "Топливо"),
            graph("intake_temp","Температура воздуха","°C","intake_temp" to "На впуске","charge_temp" to "После интеркулера"),
            graph("fuel_control","Управление топливной системой","%","fuel_metering" to "Дозирующий клапан","rail_control" to "Регулятор давления"),
            graph("injection","Количество впрыска","мг/цикл","injection_target" to "Заданное","injection_actual" to "Фактическое"),
            graph("injector_balance","Коррекции форсунок · пример 6 цилиндров","мг/цикл",
                *Array(6){("injector_"+(it+1)) to ("Цилиндр "+(it+1))}),
            graph("turbo","Управление турбиной","%","turbo_target" to "Заданное положение","turbo_actual" to "Фактическое положение")
        )),
        MiniParameterGroup("Запуск двигателя", listOf(
            graph("start_mode","Режим стартера","код","start_mode" to "Режим стартера")
        )),
        
        MiniParameterGroup("Газовое топливо", listOf(
            graph("gas_in","Давление газа перед клапаном, абсолютное","кПа","gas_in" to "Давление газа перед клапаном, абсолютное"),
            graph("gas_valve_delta","Перепад на газовом клапане","кПа","gas_valve_delta" to "Перепад на газовом клапане"),
            graph("gas_air_delta","Перепад давлений воздуха и топлива","кПа","gas_air_delta" to "Перепад давлений воздуха и топлива"),
            graph("gas_out","Давление газа после клапана, абсолютное","кПа","gas_out" to "Давление газа после клапана, абсолютное")
        )),
        
        MiniParameterGroup("Температуры и смазка",listOf(
            graph("cooling","Температура двигателя","°C","coolant" to "Охлаждающая жидкость","oil_temp" to "Масло"),
            graph("oil_pressure","Давление масла","бар","oil_pressure" to "Фактическое"),
            graph("engine_oil_level","Уровень масла двигателя","%","engine_oil_level" to "Уровень"),
            graph("turbo_oil_temp","Температура масла турбокомпрессора","°C","turbo_oil_temp" to "Температура"),
            graph("intercooler_temp","Температура интеркулера","°C","intercooler_temp" to "Температура"),
            graph("intercooler_thermostat","Открытие термостата интеркулера","%","intercooler_thermostat" to "Открытие")
        )),
        MiniParameterGroup("Педали, клавиши и переключатели",listOf(
            graph("pedal","Положение педали","%","pedal" to "Педаль акселератора"),
            graph("pedal_switches","Концевики педалей","0/1","brake_switch" to "Тормоз","clutch_switch" to "Сцепление"),
            graph("driver_switches","Клавиши управления","0/1","cruise_switch" to "Круиз-контроль","pto_switch" to "Кнопка КОМ"),
            graph("two_speed_axle","Переключатель двухскоростного моста","0/1","two_speed_axle" to "Переключатель двухскоростного моста"),
            graph("cc_pause","Пауза круиз-контроля","0/1","cc_pause" to "Пауза круиз-контроля"),
            graph("park_hold_request","Запрошен запрет отпускания стояночного тормоза","0/1","park_hold_request" to "Запрошен запрет отпускания стояночного тормоза"),
            graph("cc_enable","Разрешение круиз-контроля","0/1","cc_enable" to "Разрешение круиз-контроля"),
            graph("cc_set","Кнопка SET","0/1","cc_set" to "Кнопка SET"),
            graph("cc_coast","Кнопка замедления","0/1","cc_coast" to "Кнопка замедления"),
            graph("cc_resume","Кнопка RESUME","0/1","cc_resume" to "Кнопка RESUME"),
            graph("cc_accel","Кнопка ускорения","0/1","cc_accel" to "Кнопка ускорения"),
            graph("cc_set_speed","Заданная скорость круиз-контроля","км/ч","cc_set_speed" to "Заданная скорость круиз-контроля"),
            graph("pto_governor","Режим регулятора КОМ","код","pto_governor" to "Режим регулятора КОМ"),
            graph("cc_state","Режим круиз-контроля","код","cc_state" to "Режим круиз-контроля"),
            graph("idle_inc","Повышение оборотов холостого хода","0/1","idle_inc" to "Повышение оборотов холостого хода"),
            graph("idle_dec","Снижение оборотов холостого хода","0/1","idle_dec" to "Снижение оборотов холостого хода"),
            graph("engine_test_switch","Переключатель режима проверки двигателя","0/1","engine_test_switch" to "Переключатель режима проверки двигателя"),
            graph("shutdown_override_switch","Переключатель отмены остановки двигателя","0/1","shutdown_override_switch" to "Переключатель отмены остановки двигателя"),
            graph("cruise_active","Круиз-контроль · состояние","0/1","cruise_active" to "Активен")
        )),
        MiniParameterGroup("Нагрузка и питание",listOf(
            graph("load","Нагрузка двигателя","%","engine_load" to "Нагрузка"),
            graph("engine_torque","Крутящий момент относительно опорного","%","engine_torque_percent" to "Фактический","driver_torque_demand" to "Запрошенный водителем"),
            graph("voltage","Цепь замка зажигания","В","ecu_voltage" to "Напряжение после замка"),
            graph("engine_hours","Наработка двигателя","ч","engine_total_hours" to "Суммарная"),
            graph("engine_revolutions","Суммарное число оборотов двигателя","об","engine_total_revolutions" to "Счётчик")
        )),
        MiniParameterGroup("EGR и выпуск",listOf(
            graph("egr","Клапан EGR","%","egr_target" to "Заданное","egr_actual" to "Фактическое"),
            graph("exhaust","Температуры выпуска","°C","exhaust_temp" to "Перед турбиной","dpf_temp" to "Перед DPF")
        ))
    )
    private val brakes=listOf(
        MiniParameterGroup("Контуры и стояночный тормоз", listOf(
            graph("brake_apply","Давление при торможении","бар","brake_apply" to "Давление при торможении"),
            graph("brake_primary","Давление первичного контура","бар","brake_primary" to "Давление первичного контура"),
            graph("brake_secondary","Давление вторичного контура","бар","brake_secondary" to "Давление вторичного контура"),
            graph("park_actuator","Привод стояночного тормоза активен","0/1","park_actuator" to "Привод стояночного тормоза активен")
        )),
        MiniParameterGroup("Тормоза и скорость",listOf(
        graph("wheel_speed","Скорости колёс","км/ч","wheel_fl" to "Переднее левое","wheel_fr" to "Переднее правое","wheel_rl" to "Заднее левое","wheel_rr" to "Заднее правое"),
        graph("brake_pressure","Пневматическое давление","бар","brake_supply" to "Питание","brake_requested" to "Запрошенное","brake_actual" to "Фактическое"),
        graph("brake_circuits","Давление в рабочих контурах / ресиверах","бар","brake_air1" to "Контур 1","brake_air2" to "Контур 2"),
        graph("brake_pedal","Положение тормозной педали","%","brake_pedal" to "Положение"),
        graph("vehicle_speed","Расчётная скорость автомобиля","км/ч","vehicle_speed" to "Скорость"),
        graph("retarder_torque","Тормоз-замедлитель","%","retarder_torque" to "Фактический момент"),
        graph("retarder_selection","Выбор немоторного замедлителя","%","retarder_selection" to "Выбранный уровень"),
        graph("retarder_assist","Разрешение помощи замедлителя","0/1",
            "retarder_brake_assist" to "При торможении","retarder_shift_assist" to "При переключении"),
        graph("parking_brake","Стояночный тормоз","0/1","parking_brake" to "Включён")
    )),
        MiniParameterGroup("EBC1 · тягач и прицеп",listOf(
            graph("ebc1_561","ASR регулирует двигатель","0/1","ebc1_561" to "ASR регулирует двигатель"),
            graph("ebc1_562","ASR управляет тормозами","0/1","ebc1_562" to "ASR управляет тормозами"),
            graph("ebc1_563","ABS активна","0/1","ebc1_563" to "ABS активна"),
            graph("ebc1_1121","Концевик тормоза EBS","0/1","ebc1_1121" to "Концевик тормоза EBS"),
            graph("ebc1_575","Внедорожный режим ABS · переключатель","0/1","ebc1_575" to "Внедорожный режим ABS · переключатель"),
            graph("ebc1_576","Внедорожный режим ASR · переключатель","0/1","ebc1_576" to "Внедорожный режим ASR · переключатель"),
            graph("ebc1_577","Удержание на подъёме · переключатель","0/1","ebc1_577" to "Удержание на подъёме · переключатель"),
            graph("ebc1_1238","Отключение контроля тяги · переключатель","0/1","ebc1_1238" to "Отключение контроля тяги · переключатель"),
            graph("ebc1_972","Блокировка акселератора · переключатель","0/1","ebc1_972" to "Блокировка акселератора · переключатель"),
            graph("ebc1_971","Ограничение мощности · переключатель","0/1","ebc1_971" to "Ограничение мощности · переключатель"),
            graph("ebc1_970","Дополнительная остановка двигателя · переключатель","0/1","ebc1_970" to "Дополнительная остановка двигателя · переключатель"),
            graph("ebc1_969","Разрешение выносной педали · переключатель","0/1","ebc1_969" to "Разрешение выносной педали · переключатель"),
            graph("ebc1_1243","Полная работоспособность ABS","0/1","ebc1_1243" to "Полная работоспособность ABS"),
            graph("ebc1_1439","Красная лампа EBS · команда","0/1","ebc1_1439" to "Красная лампа EBS · команда"),
            graph("ebc1_1438","Жёлтая лампа ABS/EBS тягача · команда","0/1","ebc1_1438" to "Жёлтая лампа ABS/EBS тягача · команда"),
            graph("ebc1_1793","Индикатор ATC/ASR · команда","0/1","ebc1_1793" to "Индикатор ATC/ASR · команда"),
            graph("ebc1_2911","Остановочный тормоз · переключатель","0/1","ebc1_2911" to "Остановочный тормоз · переключатель"),
            graph("ebc1_1836","ABS прицепа регулирует тормоза","0/1","ebc1_1836" to "ABS прицепа регулирует тормоза"),
            graph("ebc1_1792","Лампа ABS прицепа на тягаче · команда","0/1","ebc1_1792" to "Лампа ABS прицепа на тягаче · команда"),
            graph("ebc1_973","Выбор уровня моторного тормоза","%","ebc1_973" to "Выбор уровня моторного тормоза"),
            graph("ebc1_1481","Адрес устройства управления тормозами","SA","ebc1_1481" to "Адрес устройства управления тормозами")
        )),
        MiniParameterGroup("Ход тормозных механизмов · тягач",listOf(
            graph("stroke_3785","Тягач · ось 1 · слева","код","stroke_3785" to "Тягач · ось 1 · слева"),
            graph("stroke_3786","Тягач · ось 1 · справа","код","stroke_3786" to "Тягач · ось 1 · справа"),
            graph("stroke_3787","Тягач · ось 2 · слева","код","stroke_3787" to "Тягач · ось 2 · слева"),
            graph("stroke_3788","Тягач · ось 2 · справа","код","stroke_3788" to "Тягач · ось 2 · справа"),
            graph("stroke_3789","Тягач · ось 3 · слева","код","stroke_3789" to "Тягач · ось 3 · слева"),
            graph("stroke_3790","Тягач · ось 3 · справа","код","stroke_3790" to "Тягач · ось 3 · справа"),
            graph("stroke_3791","Тягач · ось 4 · слева","код","stroke_3791" to "Тягач · ось 4 · слева"),
            graph("stroke_3792","Тягач · ось 4 · справа","код","stroke_3792" to "Тягач · ось 4 · справа"),
            graph("stroke_3793","Тягач · ось 5 · слева","код","stroke_3793" to "Тягач · ось 5 · слева"),
            graph("stroke_3794","Тягач · ось 5 · справа","код","stroke_3794" to "Тягач · ось 5 · справа")
        )),
        MiniParameterGroup("Ход тормозных механизмов · прицеп",listOf(
            graph("stroke_3795","Прицеп · ось 1 · слева","код","stroke_3795" to "Прицеп · ось 1 · слева"),
            graph("stroke_3796","Прицеп · ось 1 · справа","код","stroke_3796" to "Прицеп · ось 1 · справа"),
            graph("stroke_3797","Прицеп · ось 2 · слева","код","stroke_3797" to "Прицеп · ось 2 · слева"),
            graph("stroke_3798","Прицеп · ось 2 · справа","код","stroke_3798" to "Прицеп · ось 2 · справа"),
            graph("stroke_3799","Прицеп · ось 3 · слева","код","stroke_3799" to "Прицеп · ось 3 · слева"),
            graph("stroke_3800","Прицеп · ось 3 · справа","код","stroke_3800" to "Прицеп · ось 3 · справа"),
            graph("stroke_3801","Прицеп · ось 4 · слева","код","stroke_3801" to "Прицеп · ось 4 · слева"),
            graph("stroke_3802","Прицеп · ось 4 · справа","код","stroke_3802" to "Прицеп · ось 4 · справа"),
            graph("stroke_3803","Прицеп · ось 5 · слева","код","stroke_3803" to "Прицеп · ось 5 · слева"),
            graph("stroke_3804","Прицеп · ось 5 · справа","код","stroke_3804" to "Прицеп · ось 5 · справа")
        )),
        MiniParameterGroup("Остаток тормозных накладок",listOf(
            graph("lining_1099","Остаток накладки · Передняя ось · слева","%","lining_1099" to "Остаток накладки · Передняя ось · слева"),
            graph("lining_1100","Остаток накладки · Передняя ось · справа","%","lining_1100" to "Остаток накладки · Передняя ось · справа"),
            graph("lining_1101","Остаток накладки · Задняя ось 1 · слева","%","lining_1101" to "Остаток накладки · Задняя ось 1 · слева"),
            graph("lining_1102","Остаток накладки · Задняя ось 1 · справа","%","lining_1102" to "Остаток накладки · Задняя ось 1 · справа"),
            graph("lining_1103","Остаток накладки · Задняя ось 2 · слева","%","lining_1103" to "Остаток накладки · Задняя ось 2 · слева"),
            graph("lining_1104","Остаток накладки · Задняя ось 2 · справа","%","lining_1104" to "Остаток накладки · Задняя ось 2 · справа"),
            graph("lining_1105","Остаток накладки · Задняя ось 3 · слева","%","lining_1105" to "Остаток накладки · Задняя ось 3 · слева"),
            graph("lining_1106","Остаток накладки · Задняя ось 3 · справа","%","lining_1106" to "Остаток накладки · Задняя ось 3 · справа")
        )),
        MiniParameterGroup("Скорости колёс · EBC2",listOf(
            graph("front_axle_speed","Средняя скорость передней оси","км/ч","front_axle_speed" to "Средняя скорость передней оси"),
            graph("wheel_delta_905","Относительная скорость · Передняя ось · слева","км/ч","wheel_delta_905" to "Относительная скорость · Передняя ось · слева"),
            graph("wheel_delta_906","Относительная скорость · Передняя ось · справа","км/ч","wheel_delta_906" to "Относительная скорость · Передняя ось · справа"),
            graph("wheel_delta_907","Относительная скорость · Задняя ось 1 · слева","км/ч","wheel_delta_907" to "Относительная скорость · Задняя ось 1 · слева"),
            graph("wheel_delta_908","Относительная скорость · Задняя ось 1 · справа","км/ч","wheel_delta_908" to "Относительная скорость · Задняя ось 1 · справа"),
            graph("wheel_delta_909","Относительная скорость · Задняя ось 2 · слева","км/ч","wheel_delta_909" to "Относительная скорость · Задняя ось 2 · слева"),
            graph("wheel_delta_910","Относительная скорость · Задняя ось 2 · справа","км/ч","wheel_delta_910" to "Относительная скорость · Задняя ось 2 · справа")
        ))
    )
    private val suspension=listOf(MiniParameterGroup("Пневмоподвеска",listOf(
        graph("height","Высота кузова","мм","height_target" to "Заданная","height_actual" to "Фактическая"),
        graph("asc_front_level","Отклонение от нормального уровня 1 · передняя ось","мм","asc_level_fl" to "Слева","asc_level_fr" to "Справа"),
        graph("asc_rear_level","Отклонение от нормального уровня 1 · задняя ось","мм","asc_level_rl" to "Слева","asc_level_rr" to "Справа"),
        graph("asc_front_pressure","Давление баллонов · передняя ось","бар","asc_pressure_fl" to "Слева","asc_pressure_fr" to "Справа"),
        graph("asc_rear_pressure","Давление баллонов · задняя ось","бар","asc_pressure_rl" to "Слева","asc_pressure_rr" to "Справа"),
        graph("asc_front_flags","Передняя ось относительно заданного уровня","0/1","asc_below_front" to "Ниже","asc_above_front" to "Выше"),
        graph("asc_rear_flags","Задняя ось относительно заданного уровня","0/1","asc_below_rear" to "Ниже","asc_above_rear" to "Выше"),
        graph("bellows","Давление в пневмобаллонах","бар","bellows_left" to "Слева","bellows_right" to "Справа")
    )))
    private val exhaust=listOf(MiniParameterGroup("SCR / DPF",listOf(
        graph("dpf_pressure","Перепад давления DPF","кПа","dpf_delta" to "Перепад давления"),
        graph("scr_temp","Температуры выхлопа","°C","scr_in_temp" to "Перед SCR","scr_out_temp" to "После SCR"),
        graph("nox","NOx","ppm","nox_in" to "До SCR","nox_out" to "После SCR"),
        graph("urea_pressure","Давление AdBlue","бар","urea_target" to "Заданное","urea_actual" to "Фактическое"),
        graph("def_level","Уровень AdBlue","%","def_level" to "Уровень"),
        graph("def_temp","Температура AdBlue","°C","def_temp" to "В баке"),
        graph("dpf_load","Загрузка DPF по расчёту ЭБУ","%","dpf_soot" to "Сажа","dpf_ash" to "Зола"),
        graph("at1_nox","NOx · вход и выход системы нейтрализации","ppm","at1_nox_in" to "Вход · SPN 3216","at1_nox_out" to "Выход · SPN 3226")
    )),
        MiniParameterGroup("AdBlue · дозирование SCR 1",listOf(
            graph("scr_spn_4331","SCR 1 · Фактическая подача","г/ч","scr_spn_4331" to "SCR 1 · Фактическая подача"),
            graph("scr_spn_4332","SCR 1 · Режим системы","код","scr_spn_4332" to "SCR 1 · Режим системы"),
            graph("scr_spn_4333","SCR 1 · Показание интегратора","г","scr_spn_4333" to "SCR 1 · Показание интегратора"),
            graph("scr_spn_4348","SCR 1 · Запрошенная подача","г/ч","scr_spn_4348" to "SCR 1 · Запрошенная подача"),
            graph("scr_spn_4349","SCR 1 · Запрошенный режим","код","scr_spn_4349" to "SCR 1 · Запрошенный режим"),
            graph("scr_spn_4350","SCR 1 · Задание интегратора","г","scr_spn_4350" to "SCR 1 · Задание интегратора"),
            graph("scr_spn_4334","SCR 1 · Абсолютное давление у дозатора","кПа","scr_spn_4334" to "SCR 1 · Абсолютное давление у дозатора"),
            graph("scr_spn_4335","SCR 1 · Абсолютное давление воздуха дозирования","кПа","scr_spn_4335" to "SCR 1 · Абсолютное давление воздуха дозирования"),
            graph("scr_spn_4336","SCR 1 · Клапан подачи воздуха","%","scr_spn_4336" to "SCR 1 · Клапан подачи воздуха"),
            graph("scr_spn_4337","SCR 1 · Температура AdBlue у дозатора","°C","scr_spn_4337" to "SCR 1 · Температура AdBlue у дозатора"),
            graph("scr_spn_4338","SCR 1 · Запрос снижения температуры выхлопа","ступень","scr_spn_4338" to "SCR 1 · Запрос снижения температуры выхлопа"),
            graph("scr_spn_4339","SCR 1 · Обратная связь активна","0/1","scr_spn_4339" to "SCR 1 · Обратная связь активна"),
            graph("scr_spn_4340","SCR 1 · Подогрев линии 1","код","scr_spn_4340" to "SCR 1 · Подогрев линии 1"),
            graph("scr_spn_4342","SCR 1 · Подогрев линии 2","код","scr_spn_4342" to "SCR 1 · Подогрев линии 2"),
            graph("scr_spn_4344","SCR 1 · Подогрев линии 3","код","scr_spn_4344" to "SCR 1 · Подогрев линии 3"),
            graph("scr_spn_4346","SCR 1 · Подогрев линии 4","код","scr_spn_4346" to "SCR 1 · Подогрев линии 4")
        )),
        MiniParameterGroup("AdBlue · дозирование SCR 2",listOf(
            graph("scr_spn_4384","SCR 2 · Фактическая подача","г/ч","scr_spn_4384" to "SCR 2 · Фактическая подача"),
            graph("scr_spn_4385","SCR 2 · Режим системы","код","scr_spn_4385" to "SCR 2 · Режим системы"),
            graph("scr_spn_4386","SCR 2 · Показание интегратора","г","scr_spn_4386" to "SCR 2 · Показание интегратора"),
            graph("scr_spn_4401","SCR 2 · Запрошенная подача","г/ч","scr_spn_4401" to "SCR 2 · Запрошенная подача"),
            graph("scr_spn_4402","SCR 2 · Запрошенный режим","код","scr_spn_4402" to "SCR 2 · Запрошенный режим"),
            graph("scr_spn_4403","SCR 2 · Задание интегратора","г","scr_spn_4403" to "SCR 2 · Задание интегратора"),
            graph("scr_spn_4387","SCR 2 · Абсолютное давление у дозатора","кПа","scr_spn_4387" to "SCR 2 · Абсолютное давление у дозатора"),
            graph("scr_spn_4388","SCR 2 · Абсолютное давление воздуха дозирования","кПа","scr_spn_4388" to "SCR 2 · Абсолютное давление воздуха дозирования"),
            graph("scr_spn_4389","SCR 2 · Клапан подачи воздуха","%","scr_spn_4389" to "SCR 2 · Клапан подачи воздуха"),
            graph("scr_spn_4390","SCR 2 · Температура AdBlue у дозатора","°C","scr_spn_4390" to "SCR 2 · Температура AdBlue у дозатора"),
            graph("scr_spn_4391","SCR 2 · Запрос снижения температуры выхлопа","ступень","scr_spn_4391" to "SCR 2 · Запрос снижения температуры выхлопа"),
            graph("scr_spn_4392","SCR 2 · Обратная связь активна","0/1","scr_spn_4392" to "SCR 2 · Обратная связь активна"),
            graph("scr_spn_4393","SCR 2 · Подогрев линии 1","код","scr_spn_4393" to "SCR 2 · Подогрев линии 1"),
            graph("scr_spn_4395","SCR 2 · Подогрев линии 2","код","scr_spn_4395" to "SCR 2 · Подогрев линии 2"),
            graph("scr_spn_4397","SCR 2 · Подогрев линии 3","код","scr_spn_4397" to "SCR 2 · Подогрев линии 3"),
            graph("scr_spn_4399","SCR 2 · Подогрев линии 4","код","scr_spn_4399" to "SCR 2 · Подогрев линии 4")
        ))
    )
    private val transmission=listOf(
        MiniParameterGroup("Блокировки дифференциалов", listOf(
            graph("lock_location","Положение узла трансмиссии","код","lock_location" to "Положение узла трансмиссии"),
            graph("diff_lock_567","Передняя ось 1","0/1","diff_lock_567" to "Передняя ось 1"),
            graph("diff_lock_568","Передняя ось 2","0/1","diff_lock_568" to "Передняя ось 2"),
            graph("diff_lock_569","Задняя ось 1","0/1","diff_lock_569" to "Задняя ось 1"),
            graph("diff_lock_570","Задняя ось 2","0/1","diff_lock_570" to "Задняя ось 2"),
            graph("diff_lock_564","Центральная","0/1","diff_lock_564" to "Центральная"),
            graph("diff_lock_565","Центральная передняя","0/1","diff_lock_565" to "Центральная передняя"),
            graph("diff_lock_566","Центральная задняя","0/1","diff_lock_566" to "Центральная задняя")
        )),
        
        MiniParameterGroup("Гидравлический замедлитель", listOf(
            graph("ret_oil_pressure","Давление масла гидрозамедлителя","бар","ret_oil_pressure" to "Давление масла гидрозамедлителя"),
            graph("ret_oil_temp","Температура масла гидрозамедлителя","°C","ret_oil_temp" to "Температура масла гидрозамедлителя")
        )),
        MiniParameterGroup("КПП и сцепление",listOf(
        graph("gearbox_speed","Скорости валов","об/мин","input_speed" to "Первичный","output_speed" to "Выходной"),
        graph("clutch","Положение сцепления","%","clutch_target" to "Заданное","clutch_actual" to "Фактическое"),
        graph("gearbox_temp","Температура масла КПП","°C","gearbox_temp" to "Масло"),
        graph("clutch_slip","Проскальзывание сцепления / гидротрансформатора","%","clutch_slip" to "Проскальзывание"),
        graph("gear_position","Передача · 0 нейтраль, минус задний ход","№","gear_selected" to "Выбранная","gear_current" to "Фактическая"),
        graph("gearbox_ratio","Передаточное отношение КПП","1","gearbox_ratio" to "Фактическое"),
        graph("gearbox_oil_pressure","Давление масла КПП","бар","gearbox_oil_pressure" to "Давление"),
        graph("gearbox_oil_level","Уровень масла КПП","%","gearbox_oil_level" to "Уровень"),
        graph("gearbox_filter_delta","Перепад на фильтре КПП","бар","gearbox_filter_delta" to "Перепад")
    )))
    private val body=listOf(
        MiniParameterGroup("Зарядка и токи", listOf(
            graph("net_battery_current","Ток АКБ со знаком","А","net_battery_current" to "Ток АКБ со знаком"),
            graph("alternator_current","Ток генератора","А","alternator_current" to "Ток генератора"),
            graph("charging_voltage","Напряжение системы зарядки","В","charging_voltage" to "Напряжение системы зарядки")
        )),
        
        MiniParameterGroup("Управляемая ось",listOf(
            graph("axle_angle","Угол внутреннего колеса","°","axle_angle" to "Угол внутреннего колеса"),
            graph("axle_location","Положение оси","код","axle_location" to "Положение оси"),
            graph("axle_state","Состояние управляемой оси","код","axle_state" to "Состояние управляемой оси")
        )),
        MiniParameterGroup("Техническое обслуживание",listOf(
            graph("service_km_id","Компонент ТО по пробегу","код","service_km_id" to "Компонент ТО по пробегу"),
            graph("service_km","До ТО по пробегу","км","service_km" to "До ТО по пробегу"),
            graph("service_week_id","Компонент ТО по календарю","код","service_week_id" to "Компонент ТО по календарю"),
            graph("service_week","До ТО по календарю","нед.","service_week" to "До ТО по календарю"),
            graph("service_hour_id","Компонент ТО по наработке","код","service_hour_id" to "Компонент ТО по наработке"),
            graph("service_hour","До ТО по наработке","ч","service_hour" to "До ТО по наработке")
        )),
        MiniParameterGroup("Дополнительный отопитель",listOf(
            graph("heater_coolant","ОЖ на выходе отопителя","°C","heater_coolant" to "ОЖ на выходе отопителя"),
            graph("heater_air","Воздух на входе отопителя","°C","heater_air" to "Воздух на входе отопителя"),
            graph("heater_power","Мощность отопителя","%","heater_power" to "Мощность отопителя"),
            graph("heater_mode","Режим отопителя","код","heater_mode" to "Режим отопителя"),
            graph("heater_pump","Насос отопителя","0/1","heater_pump" to "Насос отопителя"),
            graph("heater_vent","Вентиляция кабины","0/1","heater_vent" to "Вентиляция кабины"),
            graph("heater_engine","Обогрев двигателя","0/1","heater_engine" to "Обогрев двигателя"),
            graph("heater_cab","Обогрев кабины","0/1","heater_cab" to "Обогрев кабины")
        )),
        MiniParameterGroup("Навигация и запас хода",listOf(
            graph("nav_lat","Широта","°","nav_lat" to "Широта"),
            graph("nav_lon","Долгота","°","nav_lon" to "Долгота"),
            graph("nav_course","Курс","°","nav_course" to "Курс"),
            graph("nav_speed","Скорость по навигации","км/ч","nav_speed" to "Скорость по навигации"),
            graph("nav_pitch","Продольный наклон","°","nav_pitch" to "Продольный наклон"),
            graph("nav_altitude","Высота","м","nav_altitude" to "Высота"),
            graph("hv_soc_sae","Заряд тяговой батареи · SAE 2011","%","hv_soc_sae" to "Заряд тяговой батареи · SAE 2011"),
            graph("hv_soc_bus","Заряд тяговой батареи · Bus FMS 05","%","hv_soc_bus" to "Заряд тяговой батареи · Bus FMS 05"),
            graph("hv_range","Расчётный запас хода","км","hv_range" to "Запас хода HVESS")
        )),
        MiniParameterGroup("SRS · ремни и переключатель",listOf(
            graph("srs_4952","Замок ремня · водитель","код","srs_4952" to "Замок ремня · водитель"),
            graph("srs_4953","Замок ремня · пассажир","код","srs_4953" to "Замок ремня · пассажир"),
            graph("srs_4954","Замок ремня · место 3","код","srs_4954" to "Замок ремня · место 3"),
            graph("srs_4955","Замок ремня · место 4","код","srs_4955" to "Замок ремня · место 4"),
            graph("srs_4956","Замок ремня · место 5","код","srs_4956" to "Замок ремня · место 5"),
            graph("srs_4957","Замок ремня · место 6","код","srs_4957" to "Замок ремня · место 6"),
            graph("srs_4958","Замок ремня · место 7","код","srs_4958" to "Замок ремня · место 7"),
            graph("srs_4959","Замок ремня · место 8","код","srs_4959" to "Замок ремня · место 8"),
            graph("srs_4960","Замок ремня · место 9","код","srs_4960" to "Замок ремня · место 9"),
            graph("srs_4961","Замок ремня · место 10","код","srs_4961" to "Замок ремня · место 10"),
            graph("srs_4962","Переключатель подушки пассажира","код","srs_4962" to "Переключатель подушки пассажира")
        )),
        MiniParameterGroup("SRS · классификация и занятость",listOf(
            graph("srs_4963","Классификация · водитель","код","srs_4963" to "Классификация · водитель"),
            graph("srs_4964","Классификация · пассажир","код","srs_4964" to "Классификация · пассажир"),
            graph("srs_4965","Занятость · место 3","код","srs_4965" to "Занятость · место 3"),
            graph("srs_4966","Занятость · место 4","код","srs_4966" to "Занятость · место 4"),
            graph("srs_4967","Занятость · место 5","код","srs_4967" to "Занятость · место 5"),
            graph("srs_4968","Занятость · место 6","код","srs_4968" to "Занятость · место 6"),
            graph("srs_4969","Занятость · место 7","код","srs_4969" to "Занятость · место 7"),
            graph("srs_4970","Занятость · место 8","код","srs_4970" to "Занятость · место 8"),
            graph("srs_4971","Занятость · место 9","код","srs_4971" to "Занятость · место 9"),
            graph("srs_4972","Занятость · место 10","код","srs_4972" to "Занятость · место 10")
        )),
        MiniParameterGroup("Дополнительное освещение · состояния",listOf(
            graph("body_spn_2352","Дополнительный свет фар","код","body_spn_2352" to "Дополнительный свет фар"),
            graph("body_spn_2386","Проблесковый маяк","код","body_spn_2386" to "Проблесковый маяк"),
            graph("body_spn_2392","Свет и сигнал заднего хода","код","body_spn_2392" to "Свет и сигнал заднего хода"),
            graph("body_spn_2384","Габариты оборудования","код","body_spn_2384" to "Габариты оборудования"),
            graph("body_spn_2382","Габариты тягача","код","body_spn_2382" to "Габариты тягача"),
            graph("body_spn_2380","Контурные огни оборудования","код","body_spn_2380" to "Контурные огни оборудования"),
            graph("body_spn_2378","Контурные огни тягача","код","body_spn_2378" to "Контурные огни тягача"),
            graph("body_spn_2358","Рабочий свет снизу","код","body_spn_2358" to "Рабочий свет снизу"),
            graph("body_spn_2360","Задний нижний рабочий свет","код","body_spn_2360" to "Задний нижний рабочий свет"),
            graph("body_spn_2362","Задний верхний рабочий свет","код","body_spn_2362" to "Задний верхний рабочий свет"),
            graph("body_spn_2364","Боковой нижний рабочий свет","код","body_spn_2364" to "Боковой нижний рабочий свет"),
            graph("body_spn_2366","Боковой верхний рабочий свет","код","body_spn_2366" to "Боковой верхний рабочий свет"),
            graph("body_spn_2354","Передний нижний рабочий свет","код","body_spn_2354" to "Передний нижний рабочий свет"),
            graph("body_spn_2356","Передний верхний рабочий свет","код","body_spn_2356" to "Передний верхний рабочий свет"),
            graph("body_spn_2398","Оборудование · опция 2","код","body_spn_2398" to "Оборудование · опция 2"),
            graph("body_spn_2396","Оборудование · опция 1","код","body_spn_2396" to "Оборудование · опция 1"),
            graph("body_spn_2407","Оборудование · направо","код","body_spn_2407" to "Оборудование · направо"),
            graph("body_spn_2598","Оборудование · вперёд слева","код","body_spn_2598" to "Оборудование · вперёд слева"),
            graph("body_spn_2402","Оборудование · вперёд справа","код","body_spn_2402" to "Оборудование · вперёд справа"),
            graph("body_spn_2400","Оборудование · налево","код","body_spn_2400" to "Оборудование · налево"),
            graph("body_spn_2394","Оборудование · назад","код","body_spn_2394" to "Оборудование · назад")
        )),
        MiniParameterGroup("Свет · положения переключателей",listOf(
            graph("body_spn_2873","Рабочий свет","код","body_spn_2873" to "Рабочий свет"),
            graph("body_spn_2872","Основной свет","код","body_spn_2872" to "Основной свет"),
            graph("body_spn_2876","Поворотники","код","body_spn_2876" to "Поворотники"),
            graph("body_spn_2875","Аварийная сигнализация","код","body_spn_2875" to "Аварийная сигнализация"),
            graph("body_spn_2874","Переключатель ближнего и дальнего","код","body_spn_2874" to "Переключатель ближнего и дальнего"),
            graph("body_spn_2878","Выбранная яркость подсветки дисплеев","%","body_spn_2878" to "Выбранная яркость подсветки дисплеев"),
            graph("body_spn_2877","Задержка выключения света","с","body_spn_2877" to "Задержка выключения света")
        )),
        MiniParameterGroup("Стеклоочистители и омыватели",listOf(
            graph("body_spn_2863","Стеклоочиститель · водитель","код","body_spn_2863" to "Стеклоочиститель · водитель"),
            graph("body_spn_2866","Омыватель · водитель","код","body_spn_2866" to "Омыватель · водитель"),
            graph("body_spn_2869","Регулятор паузы · водитель","%","body_spn_2869" to "Регулятор паузы · водитель"),
            graph("body_spn_2864","Стеклоочиститель · пассажир","код","body_spn_2864" to "Стеклоочиститель · пассажир"),
            graph("body_spn_2867","Омыватель · пассажир","код","body_spn_2867" to "Омыватель · пассажир"),
            graph("body_spn_2870","Регулятор паузы · пассажир","%","body_spn_2870" to "Регулятор паузы · пассажир"),
            graph("body_spn_2865","Стеклоочиститель · заднее стекло","код","body_spn_2865" to "Стеклоочиститель · заднее стекло"),
            graph("body_spn_2868","Омыватель · заднее стекло","код","body_spn_2868" to "Омыватель · заднее стекло"),
            graph("body_spn_2871","Регулятор паузы · заднее стекло","%","body_spn_2871" to "Регулятор паузы · заднее стекло")
        )),
        MiniParameterGroup("AUXIO · отсчёты АЦП",listOf(
            graph("aux_adc","Аналоговые каналы","отсчёт","aux_adc_1" to "АЦП 1","aux_adc_2" to "АЦП 2")
        )),
        MiniParameterGroup("AUXIO · дискретные каналы",(0 until 28).map { group ->
            val start=group*4+1
            graph("aux_group_$start","Каналы $start–${start+3}","код",
                *(start..start+3).map { n -> "aux_io_$n" to "Канал $n" }.toTypedArray())
        }),
        MiniParameterGroup("Автобус · сочленение",listOf(
            graph("bus_joint_angle","Угол сочленения автобуса","°","bus_joint_angle" to "Угол сочленения автобуса")
        )),
        MiniParameterGroup("Автобус · состояние дверей DC2",(1..10).map { n ->
            graph("door_$n","Дверь $n","0/1","door_${n}_locked" to "Заперта",
                "door_${n}_open" to "Открыта","door_${n}_enabled" to "Управление разрешено")
        }),
        MiniParameterGroup("Питание, окружающая среда и пробег",listOf(
        graph("battery_potential","Напряжение батареи / вход питания 1","В","battery_potential" to "Напряжение"),
        graph("ambient_air_temp","Температура окружающего воздуха","°C","ambient_air_temp" to "Температура"),
        graph("cab_temperature","Климат · кабина","°C","cab_temperature" to "Температура воздуха"),
        graph("vdhr","Пробег с шагом 5 м","км","vdhr_total" to "Суммарный","vdhr_trip" to "За поездку"),
        graph("distance_counters","Пробег автомобиля","км","vehicle_trip_distance" to "За поездку","vehicle_total_distance" to "Суммарный")
    )), MiniParameterGroup("Тахограф · TCO1",listOf(
        graph("tacho_speed","Скорость по тахографу","км/ч","tacho_speed" to "Скорость"),
        graph("tacho_shaft","Выходной вал по тахографу","об/мин","tacho_shaft" to "Обороты"),
        graph("tacho_travel","Тахограф · движение","0/1","tacho_motion" to "Движение обнаружено",
            "tacho_reverse" to "Обратное направление","tacho_overspeed" to "Превышение скорости"),
        graph("tacho_cards","Тахограф · наличие карт","0/1","tacho_card1" to "Водитель 1","tacho_card2" to "Водитель 2"),
        graph("tacho_analysis","Тахограф · режим анализа","0/1","tacho_analysis" to "Анализ активен")
    )), MiniParameterGroup("Освещение · 0 выкл., 1 вкл., 2 неисправность",listOf(
        graph("lighting_0","Фары и ходовые огни","код","lamp_running" to "Ходовые огни","lamp_low" to "Ближний","lamp_high" to "Дальний"),
        graph("lighting_3","Противотуманные огни","код","lamp_fog_front" to "Передние","lamp_fog_rear" to "Задние"),
        graph("lighting_5","Указатели поворота","код","lamp_right" to "Правый","lamp_left" to "Левый"),
        graph("lighting_7","Стоп-сигналы","код","lamp_stop_center" to "Центральный","lamp_stop_right" to "Правый","lamp_stop_left" to "Левый")
    )), MiniParameterGroup("Шины · по оси и позиции",listOf(
        graph("tire_location","Положение шины","код","tire_location" to "Код позиции"),
        graph("tire_pressure","Давление в шине","бар","tire_pressure" to "Давление в шине"),
        graph("tire_temperature","Температура боковины","°C","tire_temperature" to "Температура шины"),
        graph("tire_loss","Потеря давления","Па/с","tire_loss" to "Потеря давления")
    )), MiniParameterGroup("Радар и контроль полосы",listOf(
        graph("acc_set","Заданная скорость ACC","км/ч","acc_set" to "Заданная скорость ACC"),
        graph("acc_mode","Режим ACC","код","acc_mode" to "Режим ACC"),
        graph("acc_gap","Ступень дистанции ACC","№","acc_gap" to "Ступень дистанции ACC"),
        graph("road_curvature","Кривизна дороги","1/км","road_curvature" to "Кривизна дороги"),
        graph("acc_target","Цель обнаружена","0/1","acc_target" to "Цель обнаружена"),
        graph("acc_shutdown","Предупреждение об отключении ACC","0/1","acc_shutdown" to "Предупреждение об отключении ACC"),
        graph("acc_alert","Предупреждение о дистанции","0/1","acc_alert" to "Предупреждение о дистанции"),
        graph("fcw","Предупреждение о столкновении","0/1","fcw" to "Предупреждение о столкновении"),
        graph("forward_speed","Скорость впереди идущей машины","км/ч","forward_speed" to "Скорость цели"),
        graph("forward_distance","Расстояние до машины впереди","м","forward_distance" to "Дистанция"),
        graph("lane_departure","Выход из полосы","0/1","lane_left" to "Выход слева","lane_right" to "Выход справа"),
        graph("lane_risk","Риск выхода из полосы","0/1","lane_risk_left" to "Риск слева","lane_risk_right" to "Риск справа")
    )), MiniParameterGroup("Отбор мощности и рулевое управление",listOf(
        graph("pto_speed","Обороты вала отбора мощности","об/мин","pto_speed" to "Фактические","pto_set_speed" to "Заданные"),
        graph("pto_oil","Масло коробки отбора мощности","°C","pto_oil" to "Температура масла КОМ"),
        graph("pto_governor","Переключатели регулятора КОМ","0/1","pto_enable" to "Разрешение","pto_preset" to "Предустановка","pto_variable" to "Плавная регулировка"),
        graph("pto_switches","Кнопки регулятора КОМ","0/1","pto_set" to "Установка","pto_coast" to "Снижение","pto_resume" to "Возобновление","pto_accelerate" to "Увеличение"),
        graph("steering_turns","Счётчик оборотов руля","об","steering_turns" to "Счётчик оборотов руля"),
            graph("steering_absolute","Тип датчика руля · 0 относительный, 1 абсолютный","код","steering_absolute" to "Тип датчика руля · 0 относительный, 1 абсолютный"),
            graph("yaw_rate","Угловая скорость рыскания","рад/с","yaw_rate" to "Угловая скорость рыскания"),
            graph("lat_acceleration","Поперечное ускорение","м/с²","lat_acceleration" to "Поперечное ускорение"),
            graph("long_acceleration","Продольное ускорение","м/с²","long_acceleration" to "Продольное ускорение"),
            graph("steering_wheel_angle","Рулевое колесо","рад","steering_wheel_angle" to "Угол рулевого колеса")
    )))
    fun groups(system:TruckSystem):List<MiniParameterGroup> = when(system){
        TruckSystem.ENGINE -> engine
        TruckSystem.BRAKES -> brakes
        TruckSystem.SUSPENSION -> suspension
        TruckSystem.AFTERTREATMENT -> exhaust
        TruckSystem.TRANSMISSION -> transmission
        TruckSystem.BODY -> body
        else -> emptyList()
    }
    fun graphs(system:TruckSystem)=groups(system).flatMap{it.graphs}
}

internal enum class MiniParameterOrigin { DEMO, VERIFIED_ECU }
internal data class MiniParameterSample(val elapsedMs:Long,val utcMs:Long,val values:Map<String,Double?>,val quality:MiniSampleQuality=MiniSampleQuality.AVAILABLE)
internal data class MiniParameterRecording(
    val origin:MiniParameterOrigin,val system:TruckSystem,val channels:List<MiniChannel>,
    val durationSeconds:Int,val samples:List<MiniParameterSample>,val stoppedEarly:Boolean
)

// One actual sample per elapsed-second bucket. No backfill and no last-value
// substitution when the feed is absent. Timestamp is observation time on phone.
internal class MiniParameterRecorder(
    private val origin:MiniParameterOrigin,private val system:TruckSystem,
    val channels:List<MiniChannel>,val durationSeconds:Int
){
    init {
        require(durationSeconds in 1..60)
        require(channels.isNotEmpty() && channels.size<=64 && channels.map{it.id}.distinct().size==channels.size)
        val catalog=MiniParameterCatalog.graphs(system).flatMap{it.channels}.associateBy{it.id}
        require(channels.all{catalog[it.id]==it})
    }
    private val rows=mutableListOf<MiniParameterSample>()
    private var finished=false
    fun accept(elapsedMs:Long,utcMs:Long,values:Map<String,Double?>,quality:MiniSampleQuality=MiniSampleQuality.AVAILABLE):Boolean {
        if(finished || elapsedMs !in 0 until durationSeconds*1000L || utcMs<0)return false
        if(rows.lastOrNull()?.let{elapsedMs/1000<=it.elapsedMs/1000}==true)return false
        rows.add(MiniParameterSample(elapsedMs,utcMs,channels.associate{c->c.id to MiniParameterContinuity.storedValue(quality,values[c.id])},quality))
        return true
    }
    fun finish(elapsedMs:Long):MiniParameterRecording {
        check(!finished)
        finished=true
        return MiniParameterRecording(origin,system,channels.toList(),durationSeconds,rows.toList(),elapsedMs<durationSeconds*1000L)
    }
    // Snapshot for crash recovery only; does not finish or reset the recorder.
    fun checkpoint():MiniParameterRecording =
        MiniParameterRecording(origin,system,channels.toList(),durationSeconds,rows.toList(),true)
    fun snapshot()=rows.toList()
}

internal object MiniParameterCsv {
    private fun quote(value:String)="\""+value.replace("\"","\"\"")+"\""
    private fun stamp(ms:Long)=SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.ROOT).apply{
        timeZone=TimeZone.getTimeZone("UTC")
    }.format(Date(ms))
    fun encode(r:MiniParameterRecording):String=buildString{
        // UTF-8 BOM, semicolon separator, dot decimal. Empty value means unavailable.
        append('\uFEFF')
        append(listOf("source","system","utc","elapsed_ms","second","planned_seconds","stopped_early","quality")
            .plus(r.channels.map{it.id+" ["+it.unit+"]"}).joinToString(";"){quote(it)}).append("\r\n")
        r.samples.forEach{s->
            append(listOf(r.origin.name,r.system.name,stamp(s.utcMs),s.elapsedMs.toString(),(s.elapsedMs/1000).toString(),
                r.durationSeconds.toString(),r.stoppedEarly.toString(),s.quality.name)
                .plus(r.channels.map{MiniParameterContinuity.storedValue(s.quality,s.values[it.id])?.let{v->String.format(Locale.ROOT,"%.4f",v)}.orEmpty()})
                .joinToString(";"){quote(it)}).append("\r\n")
        }
    }
}

// Explicit synthetic preview only. Never used as fallback for an ECU feed.
internal object MiniParameterDemo {
    fun values(channels:List<MiniChannel>,elapsedMs:Long):Map<String,Double?> {
        val t=elapsedMs/1000.0
        val wave=sin(t/6.0)
        return channels.associate{c->
            val v=when(c.id){
                "rail_target" -> 850+330*wave
                "rail_actual" -> 845+320*sin((t-0.8)/6.0)
                "fuel_before_filter" -> 5.2+0.35*wave
                "fuel_after_filter" -> 4.9+0.3*wave
                "fuel_supply" -> 4.7+0.25*wave
                "boost_target" -> 165+45*wave
                "boost_actual" -> 162+43*sin((t-1.0)/6.0)
                "rpm" -> 1200+350*wave
                "air_target" -> 210+70*wave
                "air_actual" -> 208+65*sin((t-0.5)/6.0)
                "barometric" -> 101.2
                "fuel_temp" -> 42+2*wave
                "intake_temp" -> 25+wave
                "charge_temp" -> 40+6*wave
                "retarder_torque" -> -30.0+15.0*wave
                "gear_selected", "gear_current" -> 5.0
                "lock_location","start_mode" -> 0.0
                "axle_angle" -> 5.0*wave
                "axle_state","heater_mode" -> 1.0
                "axle_location" -> 16.0
                "service_hour_id","service_week_id","service_km_id" -> 0.0
                "nav_lat" -> 0.001*wave
                "nav_lon" -> 0.001*wave
                "nav_pitch" -> 2*wave
                "steering_wheel_angle" -> 0.3*wave
                "pto_speed" -> 995.0+5.0*wave
                "pto_set_speed" -> 1000.0
                "tire_location" -> 0.0
                "tire_loss" -> 0.0
                "tire_temperature" -> 28.0+wave
                "gearbox_ratio" -> 3.2+0.1*wave
                "manifold_abs" -> 160+40*wave
                "def_temp" -> 20+2*wave
                "def_level" -> 65+wave
                "dpf_soot" -> 40+5*wave
                "dpf_ash" -> 15+wave
                else -> when {
                    c.id.startsWith("injector_") -> 0.6*sin(t/4+c.id.last().digitToInt())
                    c.id.startsWith("lamp_") -> if(wave>0)1.0 else 0.0
                    c.unit=="0/1" -> if(sin(t/5+c.id.length)>0)1.0 else 0.0
                    c.unit=="%" -> 45+20*sin(t/5+c.id.length)
                    c.unit=="°C" -> 75+3*wave
                    c.unit=="бар" -> 6+0.6*wave
                    c.unit=="В" -> 27+0.2*wave
                    c.unit=="об/мин" -> 900+200*wave
                    c.unit=="км/ч" -> 35+8*wave
                    c.unit=="мм" -> 250+4*wave
                    c.unit=="ppm" -> 75+20*wave
                    c.unit=="кПа" -> 10+2*wave
                    else -> 45+8*wave
                }
            }
            c.id to v
        }
    }
}
