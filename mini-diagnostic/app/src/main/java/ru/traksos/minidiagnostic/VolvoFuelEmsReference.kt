package ru.traksos.minidiagnostic

// Literal codes; base-only bulletin codes do not match arbitrary suffixes.
internal object VolvoFuelEmsReference {
    private const val CR="https://static.nhtsa.gov/odi/tsbs/2022/MC-10213310-0001.pdf"
    private const val FILTER="https://static.nhtsa.gov/odi/tsbs/2018/MC-10153480-9999.pdf"
    private const val FSB="https://static.nhtsa.gov/odi/tsbs/2018/MC-10129136-9999.pdf"
    private const val EMS="https://www.truck-manuals.net/volvo-fault-codes/ems-fault-codes/"
    private data class Item(val family:BulletinFamily,val code:String,val title:String,val kind:String)
    private val items=listOf(
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P0094-00","Небольшая утечка в топливной системе","leak"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P228F-00","Достигнут верхний предел адаптации регулятора давления 1","reg"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P016F-00","Регулирование достигло предела при недостаточном давлении","rail"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P0087-00","Недостаточное давление в рампе","rail"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P00C6-00","Недостаточное давление рампы при прокрутке","start"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P0257-00","Дозирование топлива насосом, канал B: несоответствие диапазону","meter"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P2A17-00","Дозирование топлива насосом, канал D: несоответствие диапазону","meter"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P2A1F-00","Дозирование топлива насосом, канал F: несоответствие диапазону","meter"),
        Item(BulletinFamily.VOLVO_CR_K40914241_NA,"P008A-00","Недостаточное давление низкого контура","feed"),
        Item(BulletinFamily.VOLVO_CR_FILTER_K01029637_NA,"P0087-00","Недостаточное давление в рампе","filter"),
        Item(BulletinFamily.VOLVO_CR_FILTER_K01029637_NA,"P016F-00","Регулирование достигло предела при недостаточном давлении","filter"),
        Item(BulletinFamily.VOLVO_CR_FILTER_K01029637_NA,"P228F-00","Достигнут верхний предел адаптации регулятора давления 1","filter"),
        Item(BulletinFamily.VOLVO_ECM_FSB284064_NA,"P026C","Недостаточный массовый расход через форсунку","flow"),
        Item(BulletinFamily.VOLVO_ECM_FSB284064_NA,"P0507","Холостой ход выше ожидаемого","idle"),
        Item(BulletinFamily.VOLVO_ECM_FSB284064_NA,"P226C","Замедленная реакция наддува","boost"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P2002","Эффективность сажевого фильтра","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P0422","Недостаточная эффективность катализатора 2","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P226D","Признаки отсутствия фильтрующего элемента DPF","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P249C","Время начала дозирования DEF","def"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P208E","Засорение дозатора DEF","def"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P2459","Слишком частая регенерация","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P24A4","Высокое накопление сажи","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P10FE","Умеренно высокое накопление сажи","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P249F","Слишком долгое установление замкнутого управления регенерацией","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P24A0","Недостаточная температура регенерации при пределе регулирования","dpf"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P208A","Обрыв цепи насоса DEF","def"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P20CF","Топливный дозатор AHI заклинил открытым","ahi"),
        Item(BulletinFamily.VOLVO_ACM_FSB284064_NA,"P205B","Температура бака DEF: несоответствие низкого показания","def"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020113","Форсунка цилиндра 1, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P026200","Форсунка цилиндра 1: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02CD00","Форсунка цилиндра 1: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100D18","Форсунка цилиндра 1: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020213","Форсунка цилиндра 2, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P026500","Форсунка цилиндра 2: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02CF00","Форсунка цилиндра 2: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100E18","Форсунка цилиндра 2: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020313","Форсунка цилиндра 3, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P026800","Форсунка цилиндра 3: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02D100","Форсунка цилиндра 3: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100F18","Форсунка цилиндра 3: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020413","Форсунка цилиндра 4, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P027100","Форсунка цилиндра 4: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02D300","Форсунка цилиндра 4: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101018","Форсунка цилиндра 4: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020513","Форсунка цилиндра 5, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P027400","Форсунка цилиндра 5: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02D500","Форсунка цилиндра 5: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101518","Форсунка цилиндра 5: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P020613","Форсунка цилиндра 6, цепь A: обрыв","injOpen"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P027700","Форсунка цилиндра 6: высокий сигнал","injHigh"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P02D700","Форсунка цилиндра 6: коррекция достигла верхнего предела","trim"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101618","Форсунка цилиндра 6: ток ниже порога","injCurrent"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P011200","Низкий сигнал датчика температуры впуска","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P011513","Обрыв цепи датчика температуры ОЖ","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P011700","Низкий сигнал датчика температуры ОЖ","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P019513","Обрыв цепи датчика температуры масла","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P019700","Низкий сигнал датчика температуры масла","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P021700","Перегрев охлаждающей жидкости","heat"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P021900","Превышение оборотов двигателя","speed"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P023400","Избыточное давление наддува","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P024313","Обрыв цепи электромагнитного клапана перепуска турбины","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P024471","Клапан перепуска заклинил закрытым","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P024500","Низкий сигнал управления перепуском","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P024600","Высокий сигнал управления перепуском","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P029800","Перегрев масла","heat"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P029900","Недостаточный наддув","boost"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P033531","Нет сигнала коленвала","sync"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P033638","Недостоверная частота сигнала коленвала","sync"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P033900","Прерывистый сигнал коленвала","sync"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P034031","Нет сигнала распредвала","sync"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P034138","Недостоверная частота сигнала распредвала","sync"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047013","Обрыв цепи датчика давления выхлопа","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047164","Недостоверный сигнал давления выхлопа","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047513","Обрыв цепи клапана давления выхлопа","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047700","Низкий сигнал управления клапаном давления выхлопа","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047800","Высокий сигнал управления клапаном давления выхлопа","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P047F71","Клапан давления выхлопа заклинил открытым","exhaust"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P051A13","Обрыв цепи датчика давления картера","crank"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P051B64","Недостоверное давление картера","crank"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P052013","Обрыв цепи датчика давления масла A","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P052300","Высокий сигнал давления масла","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P052400","Низкое давление масла","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P052612","Замыкание цепи датчика скорости вентилятора на питание","fan"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P053E00","Повышенное давление картера","crank"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P055A13","Обрыв цепи датчика давления масла B","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P055B64","Недостоверное давление масла охлаждения поршней","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P055D00","Высокий сигнал датчика давления масла охлаждения поршней","oil"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100211","Замыкание управления реле предпускового подогрева на массу","preheat"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100212","Замыкание управления реле подогрева на питание","preheat"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100213","Обрыв управления реле подогрева","preheat"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100629","Недостоверный сигнал температуры впуска","temp"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P100713","Обрыв цепи индикатора воздушного фильтра","air"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P10F200","Низкий сигнал индикатора воздушного фильтра","air"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P10F300","Высокий сигнал индикатора воздушного фильтра","air"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101711","Замыкание клапана слива воды из топлива на массу","water"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101712","Замыкание клапана слива воды из топлива на питание","water"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P101713","Обрыв цепи клапана слива воды из топлива","water"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P102111","Замыкание управления VCB на массу","vcb"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P102112","Замыкание управления VCB на питание","vcb"),
        Item(BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,"P102113","Обрыв управления VCB","vcb")
    )
    private fun source(i:Item)=when(i.family){
        BulletinFamily.VOLVO_CR_K40914241_NA->CR
        BulletinFamily.VOLVO_CR_FILTER_K01029637_NA->FILTER
        BulletinFamily.VOLVO_ECM_FSB284064_NA,BulletinFamily.VOLVO_ACM_FSB284064_NA->FSB
        else->EMS
    }
    val entries=items.map{TruckBulletinCode(it.family,it.code,it.title,source(it))}
    private val checks=mapOf(
        "leak" to "Проверить герметичность системы по заводской процедуре, отдельно контур низкого давления и высоконапорную часть. Не искать утечку рукой.",
        "reg" to "Сопоставить заданное и фактическое давление, состояние низкого контура, управляющие сигналы регулятора и связанные DTC; не менять регулятор по одному коду.",
        "rail" to "Проверить подачу, фильтры, достоверность давления рампы и связанные коды; тест утечек только по процедуре изготовителя.",
        "start" to "Сохранить данные прокрутки, проверить АКБ, обороты пуска, подачу и фактическое давление; сравнить с заводскими условиями.",
        "meter" to "Уточнить канал B/D/F по схеме конкретной топливной системы; проверить питание, жгут, подачу и отклик. Не назначать номер цилиндра по букве канала.",
        "feed" to "Проверить уровень, вентиляцию бака, подсос воздуха, фильтры и насос подачи; измерить давление только штатным методом.",
        "filter" to "Осмотреть вентиляцию бака и соединения, проверить уплотнение вторичного фильтра и следы загрязнения; сохранить фотографии фильтра и его маркировки. При подтверждении дефекта обратиться к штатной процедуре; не делать вывод о необходимости замены всех форсунок без диагностики.",
        "flow" to "Сопоставить работу цилиндров, подачу и связанные коды. Не считать низкий массовый расход доказательством отказа одной конкретной форсунки.",
        "idle" to "Проверить команду и фактические обороты, педаль, PTO и связанные коды управления двигателем.",
        "boost" to "Проверить герметичность впуска/наддува, датчики, команду и обратную связь привода. Не принуждать привод турбины к движению.",
        "dpf" to "Проверить достоверность температур, перепада давления, расчёта сажи и состояние выпускной системы; не запускать принудительную регенерацию при неподтверждённой исправности. Не удалять DPF.",
        "def" to "Проверить уровень/качество реагента, температуру, герметичность, электрическую цепь и работу насоса или дозатора штатным тестом. Не отключать SCR.",
        "ahi" to "При подозрении на неконтролируемую подачу топлива прекратить регенерацию и безопасно остановить автомобиль. Проверить дозатор, подачу и связанные коды в сервисе.",
        "injOpen" to "Уточнить тип форсунки, проверить разъём, жгут под крышкой и соответствие цилиндра схеме. Обесточить и отключить цепь по процедуре перед проверкой целостности.",
        "injHigh" to "Проверить проводку и разъём соответствующей форсунки на повреждение и нежелательную связь с питанием только по заводской схеме. Не подавать внешнее напряжение.",
        "injCurrent" to "Проверить контакты и целостность цепи, оценить ток штатным тестом. Не считать сопротивление универсальным для разных форсунок.",
        "trim" to "Проверить баланс цилиндров, компрессию, клапанные зазоры, подачу топлива и корректность кодирования форсунки по процедуре; предельная коррекция не доказывает её отказ.",
        "temp" to "При остывшем двигателе сравнить температуру с независимым измерением и другими датчиками; проверить цепь и разъём. Характеристику датчика сверить по номеру детали.",
        "heat" to "Безопасно остановиться при перегреве, дать двигателю остыть. Проверить уровень, циркуляцию, теплообмен и достоверность показаний; не вскрывать горячий контур.",
        "speed" to "Проверить сохранённые обороты и условия возникновения. Не воспроизводить превышение оборотов.",
        "sync" to "Проверить крепление датчика, задающий элемент, разъём и жгут. Сопоставить сигналы коленвала и распредвала штатным измерением; не регулировать фазы по одному коду.",
        "exhaust" to "На остывшем выпуске проверить датчик/клапан и его цепи, каналы давления, команду и обратную связь. Подтвердить точное расположение по схеме.",
        "crank" to "Проверить вентиляцию картера, фактическое давление и цепь датчика; при чрезмерном давлении прекратить эксплуатацию до диагностики.",
        "oil" to "При предупреждении о низком давлении безопасно остановить двигатель. Проверить уровень и фактическое давление по заводской процедуре, затем датчик и цепь. Не считать электрический код доказательством нормального давления.",
        "fan" to "Проверить сигнал, жгут и команду вентилятора; исключить самозапуск, не приближаться к вращающемуся узлу.",
        "preheat" to "Проверить предохранитель, реле, управление и цепь нагревателя; не перемыкать силовые выводы.",
        "air" to "Осмотреть впуск, фильтр, соединения датчика и достоверность сигнала; проверить ограничения по штатному методу.",
        "water" to "Проверить водоотделитель, клапан и разъём. Исключить пролив топлива и источники зажигания.",
        "vcb" to "Проверить условия включения моторного тормоза, масло, управление и жгут. Не испытывать неисправный моторный тормоз на дороге."
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        val i=items.singleOrNull{it.family==row.family&&it.code==row.code}?:return null
        val verified=i.family!=BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS
        val extra=when(i.family){
            BulletinFamily.VOLVO_CR_K40914241_NA->"Статья 2022 требовала PTT 2.7.85 или выше и актуальную Guided Diagnostics; использовать актуальную доступную версию, записать результаты."
            BulletinFamily.VOLVO_CR_FILTER_K01029637_NA->"Сценарий K01029637 при перечисленных кодах, с проверкой применимости и обращением в сервис."
            BulletinFamily.VOLVO_ECM_FSB284064_NA,BulletinFamily.VOLVO_ACM_FSB284064_NA->"FSB 284-064 перечисляет базовый код без FTB. Проверить точную версию ПО и применимость обновления в сервисе; сохранить DTC до программирования. Не считать обновление заменой диагностики."
            else->"Вторичный список без точной ревизии; расшифровку и подтип подтвердить по заводской документации."
        }
        val values=if(i.family in setOf(BulletinFamily.VOLVO_ECM_FSB284064_NA,BulletinFamily.VOLVO_ACM_FSB284064_NA))listOf("Порог версии ПО в бюллетене 01.2018: ECM D11/D13 ≤ 22741776, D16 ≤ 22644015; ACM ≤ 22741796. Это номера ПО, не электрические нормы.") else emptyList()
        val materials=when(i.family){
            BulletinFamily.VOLVO_CR_K40914241_NA->listOf(MiniRepairMaterial("K40914241: таблица и применимость",CR+"#page=1"),MiniRepairMaterial("Подтипы в индексных тегах",CR+"#page=2"))
            BulletinFamily.VOLVO_CR_FILTER_K01029637_NA->listOf(MiniRepairMaterial("K01029637: применимость",FILTER+"#page=1"),MiniRepairMaterial("Фото вентиляции и уплотнения фильтра",FILTER+"#page=2"))
            BulletinFamily.VOLVO_ECM_FSB284064_NA,BulletinFamily.VOLVO_ACM_FSB284064_NA->listOf(MiniRepairMaterial("FSB 284-064: применимость",FSB+"#page=1"),MiniRepairMaterial("Коды и версии ПО",FSB+"#page=2"))
            else->listOf(MiniRepairMaterial("Вторичная таблица EMS",EMS))
        }
        return MiniRepairReference(i.family.title+". "+i.family.scope,i.title,
            listOf("Сохранить полный DTC, стоп-кадр и идентификаторы двигателя/ЭБУ; подтвердить исполнение по VIN.",
                "Работы на Common Rail только квалифицированным специалистом. Не ослаблять высоконапорные соединения при работающем двигателе и не проверять форсунки прямым питанием.",
                checks.getValue(i.kind),extra,"Не заменять компонент до локализации причины."),
            values+listOf("Пины, допустимое давление, сопротивление и электрические нормы конкретного исполнения не подтверждены; сверить оригинал."),
            null,materials,verified)
    }
}
