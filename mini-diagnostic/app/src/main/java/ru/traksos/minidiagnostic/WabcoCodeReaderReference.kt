package ru.traksos.minidiagnostic

// WABCO electronic Code Reader, 8159802423 (12.2019), printed pp.19–25.
// Independent SPN/FMI fields, not a Cartesian product of verified DTCs.
object WabcoCodeReaderReference {
    const val SOURCE="https://www.wabco-customercentre.com/catalog/docs/8159802423.pdf"
    private val vcs=mapOf(
        3 to "Датчик скорости колеса c",
        4 to "Датчик скорости колеса d",
        5 to "Датчик скорости колеса e",
        6 to "Датчик скорости колеса f",
        7 to "Соленоид A",
        9 to "Соленоид C",
        10 to "Соленоид B",
        11 to "Внутренний выпускной соленоид",
        211 to "GenericIO D1",
        212 to "GenericIO D2",
        213 to "Логика GenericIO",
        214 to "GenericIO D4",
        215 to "GenericIO D5",
        216 to "GenericIO A1",
        217 to "Логика GenericIO",
        218 to "Логика GenericIO",
        251 to "Электропитание",
        253 to "Калибровка памяти EEPROM",
        254 to "ЭБУ"
    )
    private val d=mapOf(
        1 to "Датчик скорости колеса c",
        2 to "Датчик скорости колеса d",
        3 to "Датчик скорости колеса e",
        4 to "Датчик скорости колеса f",
        7 to "Управление соленоидом модулятора",
        8 to "Управление соленоидом модулятора",
        10 to "Управление соленоидом релейного клапана EBS/ABS",
        58 to "Резервирование модулятора",
        59 to "Датчик давления модулятора",
        61 to "Резервирование релейного клапана EBS",
        62 to "Датчик давления релейного клапана EBS",
        69 to "Датчик нагрузки оси",
        75 to "Датчик износа",
        76 to "Нарушение задания давления / резервное торможение",
        77 to "Датчик давления клапана EBS-RE",
        78 to "Внешний датчик заданного давления либо клапан EBS-RE (зависит от системы)",
        81 to "Управляющая пневмомагистраль",
        82 to "Питающая пневмомагистраль",
        83 to "Датчик давления питания",
        84 to "Электронный коммутационный выход 1",
        85 to "Электронный коммутационный выход 2",
        86 to "Электронный коммутационный выход 5 (IN/OUT 1)",
        88 to "Датчик поперечного ускорения",
        220 to "Связь тягач–прицеп",
        221 to "Питание датчиков модулятора 24 В",
        232 to "Питание датчиков модулятора 5 В",
        246 to "Переключатель клапана EBS-RE",
        251 to "Электропитание",
        253 to "Параметры",
        254 to "Модулятор прицепа"
    )
    private val ePages=mapOf(
        22 to listOf(1,2,3,4,5,6,7,9,10,58,59,61,62,69,75,76,77,78,80,81,82,83,84,85,86,88,89,90,91,92,93,94,95),
        23 to listOf(96,97,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,137,138,139,140),
        24 to listOf(141,142,143,144,145,146,148,156,157,158,159,160,163,165,167,168,170,172,178,179,180,185,186,187,188,189,190,191,192,193,195,196,197,198,199,200,201,202,203,204,205),
        25 to listOf(206,207,208,209,210,212,213,214,215,216,217,220,250,251,253,254)
    )
    private val eOverrides=mapOf(
        9 to "Управление соленоидом модулятора",
        10 to "Управление соленоидом модулятора",
        59 to "Датчик давления релейного клапана EBS",
        62 to "Датчик давления модулятора",
        81 to "Датчик давления модулятора",
        86 to "Переключатель индикации перегрузки",
        156 to "J2497",
        172 to "Электронный модуль расширения",
        179 to "Зуммер или сигнальная лампа иммобилайзера",
        180 to "Router/Repeater",
        189 to "Блокировка контейнера или защитное торможение прицепа",
        190 to "Датчик давления блокировки контейнера или защитного торможения",
        191 to "Индикатор блокировки контейнера или переключатель защитного торможения",
        192 to "Дополнительный стоп-сигнал",
        197 to "Клапан ECAS передней оси или второй одиночный клапан",
        198 to "Клапан ECAS передней или задней оси",
        199 to "Переключатель нормального уровня",
        200 to "Счётчик моточасов GIO",
        204 to "Индикатор счётчика моточасов GIO",
        209 to "Дополнительные входные переключатели",
        212 to "Переключатель отключения подъёмной оси 1/2",
        213 to "Переключатель дистанции торможения RMS",
        217 to "Переключатель режима управления ECAS",
        250 to "J1708"
    )
    private val e by lazy {
        ePages.values.flatten().associateWith { n ->
            eOverrides[n] ?: requireNotNull(SmartBoardReference.lookup(EcuFamily.WABCO_TEBS_E,n.toString().padStart(3,'0'))).titleRu
        }
    }
    private val tebsTypes=listOf("Значение выше рабочего диапазона",
        "Значение ниже рабочего диапазона",
        "Неустойчивые или неверные данные",
        "Перенапряжение либо КЗ на питание",
        "Пониженное напряжение либо КЗ на массу",
        "Обрыв питающей цепи",
        "Избыточный ток либо замыкание на массу",
        "Чрезмерный воздушный зазор",
        "Проскальзывание",
        "Нарушение сигнала",
        "Скачок значения",
        "Особая неисправность; нужны подробности",
        "Особая неисправность; нужны подробности",
        "Ошибка характеристики",
        "Особая неисправность; нужны подробности",
        "Остаточное давление")
    private val vcsTypes=listOf("Значение слишком высокое; возможно КЗ на питание",
        "Значение слишком низкое; возможны низкое напряжение, КЗ на массу или зазор",
        "Неверное значение; возможен обрыв",
        "Перенапряжение либо КЗ на питание",
        "Пониженное напряжение либо КЗ на массу",
        "Слишком низкий ток; возможен обрыв",
        "Избыточный ток; возможно межвитковое КЗ",
        "Механический сбой; возможен дефект импульсного кольца",
        "Нетипичная частота; недопустимое проскальзывание",
        "Нетипичная форма сигнала; нет скорости колеса",
        "Резкие изменения сигнала скорости",
        "Тип неисправности не определён",
        "Внутренний электронный сбой",
        "Ошибка характеристики; возможна эксцентричность кольца",
        "Особая неисправность; см. примечание",
        "Зарезервировано; руководство указывает на неисправность ЭБУ")
    val componentCount get()=vcs.size+d.size+e.size
    val vcsComponentCount get()=vcs.size
    val dComponentCount get()=d.size
    val eComponentCount get()=e.size
    fun lookup(edition:DisplayReferenceEdition,code:String):DisplayLookup? {
        if(!Regex("[0-9]{1,3}/[0-9]{1,2}").matches(code)) return null
        val (spn,fmi)=code.split("/").map { it.toInt() }
        val component=when(edition) {
            DisplayReferenceEdition.WABCO_VCS2_READER -> vcs[spn]
            DisplayReferenceEdition.WABCO_D_READER -> d[spn]
            DisplayReferenceEdition.WABCO_E_READER -> e[spn]
            else -> return null
        } ?: return null
        val condition=(if(edition==DisplayReferenceEdition.WABCO_VCS2_READER) vcsTypes else tebsTypes).getOrNull(fmi) ?: return null
        val componentPage=when(edition) {
            DisplayReferenceEdition.WABCO_VCS2_READER -> if(spn<=9) 19 else 20
            DisplayReferenceEdition.WABCO_D_READER -> if(spn<=4) 20 else 21
            else -> ePages.entries.first { spn in it.value }.key
        }
        val typePage=when(edition) {
            DisplayReferenceEdition.WABCO_VCS2_READER -> 20
            DisplayReferenceEdition.WABCO_D_READER -> if(fmi<=11) 21 else 22
            else -> 25
        }
        return DisplayLookup(component,condition,listOf(componentPage,typePage).distinct().joinToString("\n") { SOURCE+"#page="+(it+1) },false)
    }
    internal fun exportComponents(edition:DisplayReferenceEdition):Map<Int,String> = when(edition) {
        DisplayReferenceEdition.WABCO_VCS2_READER -> vcs
        DisplayReferenceEdition.WABCO_D_READER -> d
        DisplayReferenceEdition.WABCO_E_READER -> e
        else -> error("Not an electronic reader edition")
    }.toMap()
    internal fun exportTypes(edition:DisplayReferenceEdition):List<String> = when(edition) {
        DisplayReferenceEdition.WABCO_VCS2_READER -> vcsTypes
        DisplayReferenceEdition.WABCO_D_READER, DisplayReferenceEdition.WABCO_E_READER -> tebsTypes
        else -> error("Not an electronic reader edition")
    }.toList()
}
