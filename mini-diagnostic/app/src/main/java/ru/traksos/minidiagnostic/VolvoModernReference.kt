package ru.traksos.minidiagnostic

// OEM bulletin scenarios, secondary P-code list and observed Autocom rows are distinct.
internal object VolvoModernReference {
    private const val ACM="https://static.nhtsa.gov/odi/tsbs/2021/MC-10189807-0001.pdf"
    private const val FUEL="https://static.nhtsa.gov/odi/tsbs/2020/MC-10173479-0001.pdf"
    private const val RAIL="https://static.nhtsa.gov/odi/tsbs/2020/MC-10185293-0001.pdf"
    private const val SECONDARY="https://www.truck-manuals.net/volvo-fault-codes/acm-fault-codes/"
    private const val REPORT="https://it.scribd.com/document/926258585/Volvo-Trucks-Vehicle-FH-6-2014"
    private data class Secondary(val code:String,val title:String,val kind:String)
    private val secondary=listOf(
        Secondary("P054500","Температура выхлопа: низкий сигнал","egt"),
        Secondary("P056000","Напряжение системы","power"),
        Secondary("P056200","Низкое питание ЭБУ","power"),
        Secondary("P056300","Высокое питание ЭБУ","power"),
        Secondary("P060141","Контрольная сумма памяти блока","ecu"),
        Secondary("P060400","Ошибка ECC памяти программы","ecu"),
        Secondary("P060747","Сбой watchdog блока","ecu"),
        Secondary("P065800","Питание исполнительных устройств ACM 1: низкий сигнал","supply"),
        Secondary("P065900","Питание исполнительных устройств ACM 1: высокий сигнал","supply"),
        Secondary("P06B100","Питание датчиков A: низкий сигнал","supply"),
        Secondary("P06B200","Питание датчиков A: высокий сигнал","supply"),
        Secondary("P06B400","Питание датчиков B: низкий сигнал","supply"),
        Secondary("P06B500","Питание датчиков B: высокий сигнал","supply"),
        Secondary("P06E718","Питание датчиков: ток ниже порога","supply"),
        Secondary("P06E817","Питание датчиков: напряжение выше порога","supply"),
        Secondary("P202D00","Утечка в контуре давления реагента","defPressure"),
        Secondary("P203A13","Датчик уровня реагента: обрыв","defLevel"),
        Secondary("P203D00","Датчик уровня реагента: высокий сигнал","defLevel"),
        Secondary("P204700","Цепь дозирующего клапана реагента","doser"),
        Secondary("P204800","Цепь дозирующего клапана: низкий сигнал","doser"),
        Secondary("P204A13","Цепь датчика давления реагента: обрыв","defPressure"),
        Secondary("P204C00","Датчик давления реагента: низкий сигнал","defPressure"),
        Secondary("P205C00","Датчик температуры бака реагента: низкий сигнал","defTemp"),
        Secondary("P205D00","Датчик температуры бака реагента: высокий сигнал","defTemp"),
        Secondary("P208A00","Управление насосом реагента: обрыв","pump")
    )
    private val oem=listOf(
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"P21CA-00","Питание блока управления реагентом",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"P220A-1C","Питание NOx-датчика 1, ряд 1",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"P220B-1C","Питание NOx-датчика 2, ряд 1",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"P24D0-00","Низкое напряжение питания датчика твёрдых частиц",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"U029D-00","Нет связи с датчиком NOx A",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"U029E-00","Нет связи с датчиком NOx B",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"U02A2-00","Нет связи с блоком качества реагента",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"U02A3-00","Нет связи с датчиком твёрдых частиц",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_ACM_RD21001,"P0562-00","Напряжение питания ЭБУ ниже диапазона",ACM),
        TruckBulletinCode(BulletinFamily.VOLVO_FUEL_RD19026,"P008A-00","Низкое давление в контуре подачи топлива",FUEL),
        TruckBulletinCode(BulletinFamily.VOLVO_FUEL_RD19026,"P0087-00","Недостаточное давление в топливной рампе / системе, ряд 1",FUEL),
        TruckBulletinCode(BulletinFamily.VOLVO_RAIL_FSB284070,"P0194-00","Нестабильный сигнал датчика давления рампы",RAIL),
        TruckBulletinCode(BulletinFamily.VOLVO_RAIL_FSB284070,"P016E-00","Регулятор давления топлива достиг предела: давление высокое",RAIL)
    )
    private val observed=listOf(
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,"U015500","Нет связи с приборной панелью",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,"P111D00","Низкий уровень охлаждающей жидкости",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,"P250F00","Низкий уровень моторного масла",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B100015","Выход аварийной сигнализации: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B150D14","Реле K27 питания EMS: замыкание на массу или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B151814","Реле K21 обогрева зеркал: замыкание на массу или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B151A14","Реле K05 стеклоочистителя: замыкание на массу или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B151B14","Реле K06 скорости стеклоочистителя: замыкание на массу или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B152511","Цепь света 1: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B152611","Цепь света 2: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B152C13","Предохранитель F63: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153013","Предохранитель F20: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153413","Предохранитель F69: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153613","Предохранитель F48: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153813","Предохранитель F19: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153913","Предохранитель F80: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153B13","Предохранитель F21: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153C13","Предохранитель F46: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153D13","Предохранитель F37: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B153F13","Предохранитель F25: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154113","Предохранитель F91: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154413","Предохранитель F34: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154813","Предохранитель F22: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154913","Предохранитель F66: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154A13","Предохранитель F53: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154B13","Предохранитель F01: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B154F13","Предохранитель F07: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B155113","Предохранитель F06: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B155213","Предохранитель F04: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B155413","Предохранитель F64: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B155813","Предохранитель F88: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B155C13","Предохранитель F60: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B156213","Предохранитель F85: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B156516","Предохранитель F41: низкое напряжение",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157772","Реле K07: осталось разомкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157872","Реле K14: осталось разомкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157972","Реле K11: осталось разомкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157A72","Реле K22: осталось разомкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157B72","Реле K20: осталось разомкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B157973","Реле K11: осталось замкнутым",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B159F64","Недостоверность данных пробега",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15A087","Нет сообщения тахографа",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15AC00","Несоответствие времени тахографа",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15AE34","Первый канал педали акселератора; подтип не уточнён",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15AF34","Второй канал педали акселератора; подтип не уточнён",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15B116","Питание VMCU 1: ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15B216","Питание VMCU 2: ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"B15B316","Питание VMCU 3: ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"U002888","Сеть CAN шасси: отключена",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,"U114462","Несогласованность сигнала скорости колёс",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_CIOM,"U114E87","Нет сообщения дистанционного ключа",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10D018","Задний левый габарит и подсветка номера: ток ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C105B15","Левый задний ход: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C106211","Стоп-сигналы прицепа: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C106215","Стоп-сигналы прицепа: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C109D15","Левый стоп-сигнал: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C109D18","Левый стоп-сигнал: ток ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C109E15","Правый стоп-сигнал: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10A111","Передний габарит: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AC11","Левый габарит прицепа: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AC15","Левый габарит прицепа: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AD11","Правый габарит прицепа: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AD15","Правый габарит прицепа: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AE11","Левый поворотник прицепа: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AE15","Левый поворотник прицепа: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AF11","Правый поворотник прицепа: замыкание на массу",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10AF15","Правый поворотник прицепа: замыкание на плюс или обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,"C10D118","Правый задний габарит: ток ниже порога",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,"B100092","Модем GSM TGW2: нарушение работы",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,"B100213","Антенна GPS TGW2: обрыв",REPORT),
        TruckBulletinCode(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,"B100313","Антенна GSM TGW2: обрыв",REPORT)
    )
    val entries=oem+secondary.map{TruckBulletinCode(BulletinFamily.VOLVO_ACM_PCODE_SECONDARY,it.code,it.title,SECONDARY)}+observed
    private val generic="Подтвердить VIN, ревизию, полный код и активность. Сохранить отчёт и стоп-кадр. Не менять компонент по одному DTC."
    private val fuelSafe="Common Rail: опасность травмы струёй топлива. Не ослаблять соединения высокого давления на работающем двигателе; ремонт только обученным специалистом по заводской процедуре."
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        if(row !in entries || row in observed)return null
        return when(row.family){
            BulletinFamily.VOLVO_ACM_RD21001->acm(row)
            BulletinFamily.VOLVO_FUEL_RD19026->fuel(row)
            BulletinFamily.VOLVO_RAIL_FSB284070->rail(row)
            BulletinFamily.VOLVO_ACM_PCODE_SECONDARY->secondary(row)
            else->null
        }
    }
    private fun acm(row:TruckBulletinCode)=MiniRepairReference(row.family.title+". "+row.family.scope,row.description,
        listOf(generic,"При нескольких одновременных кодах питания/связи ACM проверить общий источник и массу до замены NOx, PM или блока качества реагента.",
            "Осмотреть кольцевые клеммы АКБ и массы ACM, проверить коррозию, фиксацию, падение напряжения и состояние каждой батареи под нагрузкой.",
            "Одиночный код не доказывает общий дефект питания. Если питание исправно, продолжить штатную диагностику конкретной цепи в PTT."),
        listOf("RD21-001, стр. 2: для 12 В батарейной группы после 1 минуты при 1000 об/мин, двигатель остановлен, зажигание включено: обычные свинцово-кислотные 12,4–12,6 В; AGM 12,6–12,8 В.",
            "Стр. 3: при 1000 об/мин и работающем двигателе после минуты 13,5–14,5 В; если ниже 13 В — повторить по процедуре ещё через минуту, проверить зарядку.",
            "Стр. 2: гайки клемм АКБ 20 Н·м только для указанного исполнения. Не переносить на 24 В.",
            "Стр. 1: при падении эффективного питания ACM ниже 8 В возможна потеря питания интеллектуальных датчиков; это описанный сценарий, не допустимый рабочий минимум."),
        "Питающие и массовые цепи ACM: бюллетень указывает адаптер 9990014 (62 контакта) и breakout box 9998699. Номера пинов не приведены.",
        listOf(MiniRepairMaterial("RD21-001: сочетания кодов",ACM+"#page=1"),MiniRepairMaterial("Проверка питания и АКБ",ACM+"#page=2"),MiniRepairMaterial("Проверка зарядки",ACM+"#page=3")),true)
    private fun fuel(row:TruckBulletinCode)=MiniRepairReference(row.family.title+". "+row.family.scope,row.description,
        listOf(generic,fuelSafe,"RD19-026 применим к совместно активным P008A-00 и P0087-00. При одиночной ошибке использовать отдельную Guided Diagnostics.",
            "Проверить уровень топлива, вентиляцию бака, подсос воздуха, фильтры, насос подачи; сравнить давление по диагностике с заводской процедурой. При P0087 проверить датчик рампы и жгут.",
            "При применимом сценарии сервис проверяет фильтры и их совместимость: неправильный фильтр US17 может не уплотняться. После ремонта подтвердить герметичность и давление.",
            "Номера из бюллетеня, сверить по VIN: комплект Long Life 21764964 / 22474709; стандартный 21764966 / 22253547."),
        listOf("US17: вторичный фильтр 4 мкм, глубокая канавка уплотнения (стр. 2); это спецификация фильтра, не давления рампы.",
            "Рабочее давление и электрические допуски датчика в бюллетене не указаны."),null,
        listOf(MiniRepairMaterial("RD19-026: совместный сценарий и детали",FUEL+"#page=1"),MiniRepairMaterial("Расположение фильтров и иллюстрации",FUEL+"#page=2")),true)
    private fun rail(row:TruckBulletinCode)=MiniRepairReference(row.family.title+". "+row.family.scope,
        "Датчик давления Common Rail и задняя часть жгута под клапанной крышкой.",
        listOf(generic,fuelSafe,"При P0194-00 и/или P016E-00 в диапазоне выпуска бюллетень описывает износ контактов датчика и жгута; дефект может быть прерывистым.",
            "Подтвердить исполнение двигателя и наличие обновлённых компонентов. При подтверждённой применимости сервис выполняет предусмотренную замену датчика и заднего жгута по Impact 2373-03-03-06 и 2861-03-03-03.",
            "11L VGT: датчик 23488937, жгут 23502057. 13L VGT/TC: датчик 23488939, жгут 23502054. Сверить номера по VIN перед заказом."),
        listOf("Допуски давления, пины и момент затяжки датчика в FSB не приведены. Не использовать универсальные значения."),null,
        listOf(MiniRepairMaterial("FSB 284-070: детали и применимость",RAIL+"#page=1"),MiniRepairMaterial("Иллюстрация 11L",RAIL+"#page=2"),MiniRepairMaterial("Иллюстрации 13L и жгута",RAIL+"#page=3")),true)
    private val checks=mapOf(
        "egt" to "На остывшем выпуске проверить разъём, жгут и правдоподобие температуры; сверить точное место датчика.",
        "power" to "Проверить питание и массу блока под нагрузкой, АКБ, зарядку и предохранители; не переносить 12 В нормы на 24 В.",
        "ecu" to "Проверить питание, идентификаторы и связанные DTC до решения о программировании или замене.",
        "supply" to "Проверить общую питающую цепь по схеме, исключить повреждение жгута и перегрузку потребителями.",
        "defPressure" to "Проверить герметичность, фильтр, подачу и сигнал давления штатным тестом. Не открывать контур под давлением.",
        "defLevel" to "Сравнить уровень в баке с диагностикой, проверить разъём и питание по схеме.",
        "defTemp" to "Сравнить показание температуры с фактическим, проверить цепь и работу обогрева.",
        "doser" to "Проверить разъём дозатора, кристаллизацию и состояние магистралей; функциональный тест только штатным оборудованием.",
        "pump" to "Проверить питание, массу, жгут и состояние фильтра; подтвердить работу насоса штатным тестом."
    )
    private fun secondary(row:TruckBulletinCode):MiniRepairReference? {
        val s=secondary.singleOrNull{it.code==row.code}?:return null
        return MiniRepairReference(row.family.title+". "+row.family.scope,s.title,
            listOf(generic,checks.getValue(s.kind),"Не отключать систему очистки выхлопа. Оригинальная заводская расшифровка и ревизия не подтверждены."),
            listOf("Пины, питание и рабочие допуски конкретного датчика отсутствуют в источнике. Нужна схема по VIN."),null,
            listOf(MiniRepairMaterial("Вторичная таблица ACM",SECONDARY)),false)
    }
}
