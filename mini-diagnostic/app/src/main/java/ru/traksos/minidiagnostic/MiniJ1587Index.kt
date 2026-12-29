package ru.traksos.minidiagnostic

// Offline evidence only. Never convert these annotations into an adapter command.
// SAE J1708 §5.2.1, receiver synchronization only. https://s3-us-west-1.amazonaws.com/ptab-filings%2FIPR2023-00504%2F1048#page=13
// SAE J1587 FEB2002 §§3–4, A.128/192/194/234/237/243/255/384.
// https://cdn.hackaday.io/files/18651797964384/SAE%20J1587%20%282002%20Standard%29.pdf
// Renault harness: https://www.scribd.com/document/470326954/Architecture-electronique-et-fonctions-electriques-gamme-DXi
// Eaton harness: https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080J1587
internal object MiniJ1587Index {
    data class Edition(val name: String, val scope: String, val pins: String, val source: String, val url: String)
    data class Block(
        val key: String, val mid: Int, val title: String, val pids: List<Int>,
        val onRequest: List<Int>, val note: String
    ) {
        val edition get() = editions.getValue(key)
    }
    // Component model strings as printed in Caterpillar §20.13 and §24.13.
    // These are candidates, not a way to date an engine by its model.
    val engineModels = mapOf("C-10" to "cat0", "C-12" to "cat0", "C-15" to "cat0", "C-16" to "cat0",
        "C11" to "cat4", "C13" to "cat4", "C15" to "cat4")
    val editions = mapOf(
        "fh7" to Edition("Volvo · FM / FH Version 2 · 20177893",
            "Редакция 09.2007. Начальные CHID A652195, B486535, E735697, CKD875563. Выбирать по изданию схемы и комплектации. Указаны нижние границы, последующие редакции могут отличаться.",
            "Схема XA, стр. 107. Диагностический разъём X01 на 8 контактов. J1708/J1587. Номера выводов проверять по жгуту автомобиля. Не переносить распиновку OBD13 с VN.",
            "Volvo Group 37 · 20177893 · XA, с. 107 и указатель, с. 119",
            "https://cargeek.live/docs/Volvo_FH_FM_Wiring_Diagram.pdf#page=121"),
        "fh8" to Edition("Volvo · FM / FH VAL-BAS4, VAL-CHD2 · 20160445",
            "Редакция 09.2008. FM и FH VAL-BAS4, VAL-CHD2. Начальные CHID A678743, B532897, CKD882147. Проверять комплектацию по соответствующему выпуску схемы.",
            "Разъём диагностики X01, схема XA, с. 114 для J1708/J1587. Схема XB относится к J1939. Номера выводов сверять по жгуту автомобиля.",
            "Volvo Group 37 · 20160445 · XA, с. 114 и указатель, с. 127",
            "https://studylib.net/doc/25968240/wiring-diagram-ver.02-chid-a-678743-"),
        "ren" to Edition("Renault Trucks · DXi",
            "Magnum, Premium, Kerax, Midlum. Таблица G0013/11 перечисляет семейство в целом. Коды MID не подтверждают состав машины или доступность каждого узла через колодку.",
            "Для варианта DXi из учебной схемы — EOBD 16, J1587-1 на 12 (+), 13 (−), провода 0010/0011. Вторая линия радио и панели до марта 2008 года для этой диагностики не применяется.",
            "Renault Trucks G0013/11, с. 7 · Architecture DXi, с. 3",
            "https://www.5021.tips/ujanja/wp-content/uploads/2024/07/technical-note-diagnostics-i-subject-programming-an-electronic-control-unit.pdf#page=7"),
        "vol" to Edition("Volvo · VN / VHD / VAH",
            "Северная Америка, таблицы VECU4. Для FH и FM эти таблицы не подтверждают применимость. Годы указаны для сообщений и не гарантируют конкретный разъём.",
            "На 9-контактном варианте F/G — A/B. На J1962 OBD13 линия J1708 на 12 (+), 13 (−). На этом же OBD13 для J1939 отведены 3/11, для ISO 15765 — 6/14. Сверить версию жгута.",
            "Volvo USA170229709, §3, с. 41–42, 52–54, 62",
            "https://www.volvotrucks.mx/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu4-updates.pdf#page=52"),
        "cat0" to Edition("Caterpillar · C-10 / C-12 / C-15 / C-16",
            "Грузовое исполнение 2000 года. В PID 243 проверяется поле CTRPL и точное обозначение с дефисом. Совпадения MID 128 недостаточно.",
            "На 6-контактной колодке схемы 40 линия J1587 на A (+), B (−). Для 9-контактной по схеме 41 — F (+), G (−). Нумерацию между колодками не переносить.",
            "Caterpillar · §20.13 и схемы 40–41",
            "https://www.manualzz.com/doc/34388084/caterpillar-c-10-2000--c-12-2000--c-15-2000--c-16-2000-tr..."),
        "cat4" to Edition("Caterpillar · C11 / C13 / C15",
            "Исполнение EPA 2004. В PID 243 проверяется CTRPL и точное обозначение без дефиса. Профиль выбирается только для соответствующей редакции.",
            "J1708/J1587 на диагностическом жгуте ECM. Сверить исполнение жгута по LEBT3886-03. Полярность разъёма другой серии здесь не применяется.",
            "Caterpillar LEBT3886-03, §24.13",
            "https://pdfcoffee.com/c11-c13-c15-electrical-guide-2-pdf-free.html"),
        "gen" to Edition("Eaton · AutoShift / UltraShift Gen 3",
            "TRIG0930 и TRTS0930. Пары идентификаторов учитываются только при выборе именно этого семейства.",
            "9-контактный разъём по схеме Eaton. J1587 идёт с F (+) и G (−) на контакты 10 и 11 разъёма TECU со стороны жгута машины. Сверить модификацию.",
            "Eaton TRIG0930 / TRTS0930",
            "https://www.eaton.com/content/dam/eaton/products/transmissions/vehicle-transmissions/installation-guides/eaton-autoshift-ultrashift-transmission-installation-guide-trig0930-en-us.pdf#page=64"),
        "plus" to Edition("Eaton · UltraShift PLUS",
            "Вариант TRIG1110. Для идентификации и отчёта об ошибке сверить исполнение сцепления ECA.",
            "9-контактный разъём по схеме Eaton. J1587 идёт с F (+) и G (−) на контакты 10 и 11 разъёма TECU со стороны жгута машины. Сверить модификацию.",
            "Eaton TRIG1110 / TRTS0940",
            "https://www.eatoncummins.com/content/dam/eaton-cummins/products/ultrashiftplus/ultrashift-plus-installation-guide-TRIG1110-en-us.pdf"),
        "adv" to Edition("Eaton · Fuller Advantage",
            "Вариант TRIG0980. Выбрать по обозначению коробки и сверить версию привода ECA.",
            "9-контактный разъём по схеме Eaton. J1587 идёт с F (+) и G (−) на контакты 10 и 11 разъёма TECU со стороны жгута машины. Сверить модификацию.",
            "Eaton TRIG0980 / TRTS0980",
            "https://www.eaton.com/content/dam/eaton-cummins/products/fulleradvantageautomated/ecjv-fuller-advantage-automated-transmission-installation-guide-trig0980-en-us.pdf#page=63"),
    )
    val blocks = listOf(
        Block("fh7", 128, "A14 EMS · двигатель", emptyList(), emptyList(), ""),
        Block("fh7", 130, "A13B TECU · коробка передач", emptyList(), emptyList(), ""),
        Block("fh7", 136, "A12 ABS / A21 EBS", emptyList(), emptyList(), "Адрес общий для двух обозначений. По одному MID выбрать блок нельзя."),
        Block("fh7", 140, "A03 Панель приборов", emptyList(), emptyList(), ""),
        Block("fh7", 141, "A125 TGW · телематический шлюз", emptyList(), emptyList(), ""),
        Block("fh7", 142, "A102 Volvo Link", emptyList(), emptyList(), ""),
        Block("fh7", 144, "A17 VECU · управление автомобилем", emptyList(), emptyList(), ""),
        Block("fh7", 146, "A34 Климатическая установка", emptyList(), emptyList(), ""),
        Block("fh7", 150, "A16 ECS · пневмоподвеска", emptyList(), emptyList(), ""),
        Block("fh7", 163, "A20 Иммобилайзер", emptyList(), emptyList(), ""),
        Block("fh7", 166, "A77 TPM · давление в шинах", emptyList(), emptyList(), ""),
        Block("fh7", 179, "A94 Шлюз FMS", emptyList(), emptyList(), ""),
        Block("fh7", 184, "A59 RAS · подруливание задней оси", emptyList(), emptyList(), ""),
        Block("fh7", 203, "A22 FMS · управление парком / A126 TTU · телематический терминал", emptyList(), emptyList(), "Адрес общий для двух обозначений. По одному MID выбрать блок нельзя."),
        Block("fh7", 206, "A07 Радио", emptyList(), emptyList(), ""),
        Block("fh7", 214, "A31 Охранная сигнализация", emptyList(), emptyList(), ""),
        Block("fh7", 216, "A27 LCM · освещение", emptyList(), emptyList(), ""),
        Block("fh7", 219, "B120 Радар ACC", emptyList(), emptyList(), ""),
        Block("fh7", 220, "A33 Тахограф", emptyList(), emptyList(), ""),
        Block("fh7", 222, "A13C Ретардер", emptyList(), emptyList(), ""),
        Block("fh7", 223, "A109 GSECU · селектор КПП", emptyList(), emptyList(), ""),
        Block("fh7", 231, "A09 Телефон", emptyList(), emptyList(), ""),
        Block("fh7", 232, "A15 SRS · подушки безопасности", emptyList(), emptyList(), ""),
        Block("fh7", 238, "A26 DACU", emptyList(), emptyList(), ""),
        Block("fh7", 248, "A60 LKS · контроль полосы", emptyList(), emptyList(), ""),
        Block("fh7", 249, "A36 BBM · надстройка", emptyList(), emptyList(), ""),
        Block("fh8", 128, "A14 EMS · двигатель", emptyList(), emptyList(), ""),
        Block("fh8", 130, "A13B TECU · коробка передач", emptyList(), emptyList(), ""),
        Block("fh8", 136, "A12 ABS / A21 EBS", emptyList(), emptyList(), "Адрес общий для двух обозначений. По одному MID выбрать блок нельзя."),
        Block("fh8", 140, "A03 Панель приборов", emptyList(), emptyList(), ""),
        Block("fh8", 141, "A125 TGW · телематический шлюз", emptyList(), emptyList(), ""),
        Block("fh8", 142, "A102 Volvo Link", emptyList(), emptyList(), ""),
        Block("fh8", 144, "A17 VECU · управление автомобилем", emptyList(), emptyList(), ""),
        Block("fh8", 146, "A34 Климатическая установка", emptyList(), emptyList(), ""),
        Block("fh8", 150, "A16 ECS · пневмоподвеска", emptyList(), emptyList(), ""),
        Block("fh8", 163, "A20 Иммобилайзер", emptyList(), emptyList(), ""),
        Block("fh8", 166, "A77 TPM · давление в шинах", emptyList(), emptyList(), ""),
        Block("fh8", 179, "A94 Шлюз FMS", emptyList(), emptyList(), ""),
        Block("fh8", 184, "A59 RAS · подруливание задней оси", emptyList(), emptyList(), ""),
        Block("fh8", 203, "A22 FMS · управление парком / A126 TTU · телематический терминал", emptyList(), emptyList(), "Адрес общий для двух обозначений. По одному MID выбрать блок нельзя."),
        Block("fh8", 204, "B212 Радар LCS · смена полосы", emptyList(), emptyList(), ""),
        Block("fh8", 206, "A07 Радио", emptyList(), emptyList(), ""),
        Block("fh8", 214, "A31 Охранная сигнализация", emptyList(), emptyList(), ""),
        Block("fh8", 216, "A27 LCM · освещение", emptyList(), emptyList(), ""),
        Block("fh8", 219, "B120 Радар ACC", emptyList(), emptyList(), ""),
        Block("fh8", 220, "A33 Тахограф", emptyList(), emptyList(), ""),
        Block("fh8", 222, "A13C Ретардер", emptyList(), emptyList(), ""),
        Block("fh8", 223, "A109 GSECU · селектор КПП", emptyList(), emptyList(), ""),
        Block("fh8", 231, "A09 Телефон", emptyList(), emptyList(), ""),
        Block("fh8", 232, "A15 SRS · подушки безопасности", emptyList(), emptyList(), ""),
        Block("fh8", 238, "A26 DACU", emptyList(), emptyList(), ""),
        Block("fh8", 248, "A60 LKS · контроль полосы", emptyList(), emptyList(), ""),
        Block("fh8", 249, "A36 BBM · надстройка", emptyList(), emptyList(), ""),
        Block("ren", 128, "EMS 2 · двигатель", emptyList(), emptyList(), ""),
        Block("ren", 130, "TECU · роботизированная КПП", emptyList(), emptyList(), ""),
        Block("ren", 136, "EBS / ESP · тормозная система", emptyList(), emptyList(), ""),
        Block("ren", 140, "IC04 / IC05 · приборная панель", emptyList(), emptyList(), ""),
        Block("ren", 141, "DMAX GW / TGW · шлюз телематики", emptyList(), emptyList(), ""),
        Block("ren", 142, "RT LINK · связь Renault Action Link", emptyList(), emptyList(), ""),
        Block("ren", 144, "VECU · управление автомобилем", emptyList(), emptyList(), ""),
        Block("ren", 150, "ECS · подвеска", emptyList(), emptyList(), ""),
        Block("ren", 163, "IMMO · иммобилайзер", emptyList(), emptyList(), ""),
        Block("ren", 166, "TPM · шины", emptyList(), emptyList(), ""),
        Block("ren", 176, "HPCU · гибридная система шасси", emptyList(), emptyList(), ""),
        Block("ren", 179, "FMS GW · шлюз автопарка", emptyList(), emptyList(), ""),
        Block("ren", 184, "RASEC · управляемая задняя ось", emptyList(), emptyList(), ""),
        Block("ren", 185, "APM · подготовка воздуха", emptyList(), emptyList(), ""),
        Block("ren", 201, "MCU / PEC · преобразователь 600 В", emptyList(), emptyList(), ""),
        Block("ren", 203, "TTU · транспортная информация", emptyList(), emptyList(), ""),
        Block("ren", 206, "RADIO · аудиосистема", emptyList(), emptyList(), ""),
        Block("ren", 214, "AECU · сигнализация", emptyList(), emptyList(), ""),
        Block("ren", 216, "FCU · указатели поворота", emptyList(), emptyList(), ""),
        Block("ren", 220, "TACHO · тахограф", emptyList(), emptyList(), ""),
        Block("ren", 223, "GLGW / GS ECU · рычаг КПП", emptyList(), emptyList(), ""),
        Block("ren", 230, "HIOM · гибридная система кабины", emptyList(), emptyList(), ""),
        Block("ren", 233, "ADS · дозирование AdBlue", emptyList(), emptyList(), ""),
        Block("ren", 246, "BMU · управление батареей ESS", emptyList(), emptyList(), ""),
        Block("ren", 247, "DCU · преобразователь 24 В", emptyList(), emptyList(), ""),
        Block("ren", 249, "BBM · оборудование кузова", emptyList(), emptyList(), ""),
        Block("vol", 128, "Двигатель · 1998–2013", listOf(44, 45, 74, 83, 84, 92, 94, 97, 98, 100, 102, 103, 105, 106, 108, 110, 111, 122, 155, 174, 175, 183, 184, 185, 188, 190, 234, 235, 237, 243, 245, 247, 249, 250, 354, 411, 412, 439, 440), listOf(234, 237, 243), "45 и 97 по комплектации. Для 354 в таблице указано «до 2007», в J1587 FEB2002 он зарезервирован. Универсального значения для него нет."),
        Block("vol", 130, "Автоматизированная КПП · до 2013", listOf(36, 44, 162, 163, 177), emptyList(), ""),
        Block("vol", 136, "Тормоза ABS", listOf(49, 84, 151, 168), emptyList(), "Скорость PID 84 только до 2007 года."),
        Block("vol", 140, "Панель приборов · с 1998", listOf(77, 78, 80, 96, 107, 116, 117, 118, 171, 177, 234, 237, 243, 245, 251, 252), listOf(234, 237, 243), "77, 78, 80, 96, 107, 116 по комплектации. Для 177 точка измерения на входе охладителя."),
        Block("vol", 144, "VECU · с 1998", listOf(43, 44, 70, 71, 84, 85, 86, 89, 91, 150, 187, 234, 235, 237, 243), listOf(234, 237, 243), ""),
        Block("cat0", 128, "ECM · двигатель", listOf(2, 71, 74, 83, 84, 85, 86, 87, 88, 89, 91, 92, 100, 102, 105, 108, 110, 121, 166, 168, 171, 174, 175, 183, 184, 185, 187, 188, 189, 190, 194, 234, 235, 236, 237, 243, 245, 247, 248, 250, 251, 252), listOf(234, 237, 243), "PID 194 передаёт активные ошибки. Возможен составной PID 243 через PID 192. Для PID 234 описано 16 байт."),
        Block("cat4", 128, "ECM · двигатель", listOf(2, 71, 74, 83, 84, 85, 86, 87, 88, 89, 91, 92, 100, 102, 105, 108, 110, 121, 166, 168, 171, 174, 175, 183, 184, 185, 187, 188, 189, 190, 194, 234, 235, 236, 237, 243, 245, 247, 248, 250, 251, 252, 439), listOf(234, 237, 243), "PID 194 передаёт активные ошибки. Возможен составной PID 243 через PID 192. Для PID 234 описано 16 байт. Масштаб PID 439 различается в источниках, только сырое значение."),
        Block("gen", 130, "TECU · коробка передач", listOf(194), emptyList(), ""),
        Block("plus", 130, "TECU · коробка передач", listOf(191, 226, 162, 163, 168, 194, 33, 54, 57, 58, 59, 60, 63, 66, 67, 158, 160, 161, 190, 234, 243, 246), listOf(33, 54, 57, 58, 59, 60, 63, 66, 67, 158, 160, 161, 190, 234, 243, 246), "PID 191 каждые 100 мс, 226 — 400 мс, 162 и 163 — 500 мс, 168 — 1 с. PID 194 при изменении или через 15 с при активной ошибке. По тишине нельзя судить об отсутствии ошибок."),
        Block("adv", 130, "TECU · коробка передач", listOf(191, 226, 162, 163, 168, 194, 33, 54, 57, 58, 59, 60, 63, 66, 67, 158, 160, 161, 190, 234, 243, 246), listOf(33, 54, 57, 58, 59, 60, 63, 66, 67, 158, 160, 161, 190, 234, 243, 246), "PID 191 каждые 100 мс, 226 — 400 мс, 162 и 163 — 500 мс, 168 — 1 с. PID 194 при изменении или через 15 с при активной ошибке. По тишине нельзя судить об отсутствии ошибок."),
    )
    val names = mapOf(
        2 to "Состояние двигателя",
        33 to "Положение цилиндра сцепления",
        36 to "Износ сцепления",
        43 to "Зажигание",
        44 to "Контрольные лампы",
        45 to "Нагреватель впуска",
        49 to "Управление ABS",
        54 to "Тормоз синхронизатора",
        57 to "Приводы КПП, группа 2",
        58 to "Привод выбора передачи",
        59 to "Положение пальца по передаче",
        60 to "Положение пальца по штоку",
        63 to "Приводы КПП, группа 1",
        66 to "Условия разрешения работы",
        67 to "Запрос и статус переключения",
        70 to "Стояночный тормоз",
        71 to "Отключение на холостом ходу",
        74 to "Ограничение скорости",
        77 to "Температура первой ведущей оси",
        78 to "Температура второй ведущей оси",
        80 to "Уровень омывателя",
        83 to "Статус ограничителя скорости",
        84 to "Скорость машины",
        85 to "Круиз-контроль",
        86 to "Заданная скорость круиза",
        87 to "Верхний предел круиза",
        88 to "Нижний предел круиза",
        89 to "Отбор мощности",
        91 to "Положение педали газа",
        92 to "Нагрузка двигателя",
        94 to "Давление подачи топлива",
        96 to "Уровень топлива",
        97 to "Вода в топливе",
        98 to "Уровень масла двигателя",
        100 to "Давление масла двигателя",
        102 to "Наддув",
        103 to "Частота вращения турбины",
        105 to "Температура впуска",
        106 to "Давление воздуха на входе",
        107 to "Перепад на воздушном фильтре",
        108 to "Атмосферное давление",
        110 to "Температура охлаждающей жидкости",
        111 to "Уровень охлаждающей жидкости",
        116 to "Давление при торможении",
        117 to "Давление первого контура",
        118 to "Давление второго контура",
        121 to "Моторный тормоз",
        122 to "Доля тормозного момента",
        150 to "Отбор мощности на КПП",
        151 to "Противобуксовочная система",
        155 to "Вспомогательные входы и выходы",
        158 to "Напряжение после выключателя",
        160 to "Обороты основного вала",
        161 to "Обороты входного вала",
        162 to "Выбранный диапазон",
        163 to "Включённый диапазон",
        166 to "Номинальная мощность",
        168 to "Напряжение питания",
        171 to "Температура снаружи",
        174 to "Температура топлива",
        175 to "Температура масла двигателя",
        177 to "Температура масла КПП",
        183 to "Расход топлива",
        184 to "Мгновенная экономичность",
        185 to "Средняя экономичность",
        187 to "Заданные обороты отбора мощности",
        188 to "Обороты холостого хода",
        189 to "Номинальные обороты двигателя",
        190 to "Обороты двигателя",
        191 to "Обороты выходного вала",
        194 to "Коды неисправностей",
        226 to "Сообщение для дисплея",
        234 to "Идентификация ПО",
        235 to "Часы холостого хода",
        236 to "Топливо на холостом ходу",
        237 to "Идентификатор машины",
        243 to "Изготовитель и модель компонента",
        245 to "Пробег",
        246 to "Наработка машины",
        247 to "Моточасы двигателя",
        248 to "Наработка отбора мощности",
        249 to "Суммарные обороты двигателя",
        250 to "Суммарный расход топлива",
        251 to "Время",
        252 to "Дата",
        354 to "Относительная влажность по таблице Volvo",
        411 to "Перепад давления EGR",
        412 to "Температура EGR",
        439 to "Расширенный наддув 1",
        440 to "Расширенный наддув 2",
    )
    fun hex(value: Int) = MiniKwpServices.hex(value)

    // Request body between the tester MID and checksum. Only published on-request
    // parameters get that label. Periodic data has an observation signature instead.
    fun info(block: Block, pid: Int): String {
        if (pid !in block.pids) return ""
        val mid = hex(block.mid)
        val octet = hex(pid and 255)
        val page = if (pid >= 256) "FF " else ""
        val signature = "$mid $page$octet"
        val mode = when {
            pid in block.onRequest -> "запрос 80 $octet $mid · ответ $signature"
            pid == 194 -> "таблица $signature"
            else -> "приём $signature"
        }
        return "PID $pid · " + names.getValue(pid) + " · " + mode
    }

    // One static descriptor for each sourced association. Never assume a target
    // from a packet without a sender or treat an unlisted Renault PID as verified.
    fun select(key: String, mid: Int, pid: Int): Block? =
        blocks.singleOrNull { it.key == key && it.mid == mid && pid in it.pids }

    fun search(query: String, key: String): List<Block> {
        val fields = Regex("""(?i)\b(MID|PID)\s*[:=]?\s*(\d+)\b""")
        val ids = fields.findAll(query).map { it.groupValues[1].uppercase() to it.groupValues[2] }.toList()
        val terms = fields.replace(query," ").trim().split(Regex("\\s+"))
        return blocks.filter { b ->
            if (key.isNotEmpty() && b.key != key) return@filter false
            val blob = b.edition.name + " " + b.edition.scope + " " + b.title + " MID " + b.mid + " 0x" + hex(b.mid) + " " +
                b.pids.joinToString(" ") { info(b, it) }
            ids.all { (field,n) ->
                if (field == "MID") b.mid.toString() == n else b.pids.any { it.toString() == n }
            } && terms.all { term -> blob.contains(term,ignoreCase = true) }
        }
    }
}
