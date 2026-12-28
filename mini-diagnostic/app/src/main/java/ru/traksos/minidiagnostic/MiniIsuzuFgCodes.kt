package ru.traksos.minidiagnostic

/** Workshop manual 1A-6 to 1A-8. A single flash number can represent multiple faults. */
internal object MiniIsuzuFgCodes {
    private const val family="bulletin:ISUZU_FG_6HK1_0809"
    private const val source="https://www.scribd.com/document/545215555/Isuzu-Engine-Control-System-6HK1-Model-2008-2009-MY-F-G-Series-Workshop-Manual"
    private const val scope="Isuzu F/G · 6HK1 · MY2008–2009 · 1A-6–1A-8. Сверьте исполнение Euro 4 и состав оборудования. Номер вспышек может соответствовать нескольким кодам."
    val rows by lazy { listOf(
        TruckReferenceExportRow(family,"literal","P0016","Несогласованность фаз коленвала и распредвала · Flash 16",source,scope),
        TruckReferenceExportRow(family,"literal","P0045","Цепь клапана управления наддувом · Flash 33",source,scope),
        TruckReferenceExportRow(family,"literal","P0079","Клапан управления выпуском · низкий сигнал · Flash 38",source,scope),
        TruckReferenceExportRow(family,"literal","P0080","Клапан управления выпуском · высокий сигнал · Flash 38",source,scope),
        TruckReferenceExportRow(family,"literal","P0087","Давление топлива ниже нормы · Flash 225",source,scope),
        TruckReferenceExportRow(family,"literal","P0088","Давление топлива выше нормы, ступень уточняется отдельно · Flash 118",source,scope),
        TruckReferenceExportRow(family,"literal","P0089","Отклонение регулирования давления топлива · Flash 151",source,scope),
        TruckReferenceExportRow(family,"literal","P0091","Регулятор давления топлива · низкий сигнал · Flash 247",source,scope),
        TruckReferenceExportRow(family,"literal","P0092","Регулятор давления топлива · высокий сигнал · Flash 247",source,scope),
        TruckReferenceExportRow(family,"literal","P0093","ЭБУ выявил признаки утечки топлива · Flash 227",source,scope),
        TruckReferenceExportRow(family,"literal","P0101","Расход воздуха вне рабочего диапазона · Flash 92",source,scope),
        TruckReferenceExportRow(family,"literal","P0102","Расход воздуха · низкий сигнал · Flash 91",source,scope),
        TruckReferenceExportRow(family,"literal","P0103","Расход воздуха · высокий сигнал · Flash 91",source,scope),
        TruckReferenceExportRow(family,"literal","P0107","Абсолютное давление во впуске · низкий сигнал · Flash 32",source,scope),
        TruckReferenceExportRow(family,"literal","P0108","Абсолютное давление во впуске · высокий сигнал · Flash 32",source,scope),
        TruckReferenceExportRow(family,"literal","P0112","Температура воздуха на впуске · низкий сигнал · Flash 22",source,scope),
        TruckReferenceExportRow(family,"literal","P0113","Температура воздуха на впуске · высокий сигнал · Flash 22",source,scope),
        TruckReferenceExportRow(family,"literal","P0116","Некорректная характеристика датчика температуры охлаждающей жидкости · Flash 23",source,scope),
        TruckReferenceExportRow(family,"literal","P0117","Температура охлаждающей жидкости · низкий сигнал · Flash 23",source,scope),
        TruckReferenceExportRow(family,"literal","P0118","Температура охлаждающей жидкости · высокий сигнал · Flash 23",source,scope),
        TruckReferenceExportRow(family,"literal","P0122","Положение дросселя · низкий сигнал · Flash 43",source,scope),
        TruckReferenceExportRow(family,"literal","P0123","Положение дросселя · высокий сигнал · Flash 43",source,scope),
        TruckReferenceExportRow(family,"literal","P0182","Температура топлива · низкий сигнал · Flash 211",source,scope),
        TruckReferenceExportRow(family,"literal","P0183","Температура топлива · высокий сигнал · Flash 211",source,scope),
        TruckReferenceExportRow(family,"literal","P0192","Давление в рампе · низкий сигнал · Flash 245",source,scope),
        TruckReferenceExportRow(family,"literal","P0193","Давление в рампе · высокий сигнал · Flash 245",source,scope),
        TruckReferenceExportRow(family,"literal","P0201","Обрыв цепи форсунки цилиндра 1 · Flash 271",source,scope),
        TruckReferenceExportRow(family,"literal","P0202","Обрыв цепи форсунки цилиндра 2 · Flash 272",source,scope),
        TruckReferenceExportRow(family,"literal","P0203","Обрыв цепи форсунки цилиндра 3 · Flash 273",source,scope),
        TruckReferenceExportRow(family,"literal","P0204","Обрыв цепи форсунки цилиндра 4 · Flash 274",source,scope),
        TruckReferenceExportRow(family,"literal","P0205","Обрыв цепи форсунки цилиндра 5 · Flash 275",source,scope),
        TruckReferenceExportRow(family,"literal","P0206","Обрыв цепи форсунки цилиндра 6 · Flash 276",source,scope),
        TruckReferenceExportRow(family,"literal","P0217","Перегрев охлаждающей жидкости · Flash 542",source,scope),
        TruckReferenceExportRow(family,"literal","P0219","Превышены допустимые обороты двигателя · Flash 543",source,scope),
        TruckReferenceExportRow(family,"literal","P0234","Наддув выше заданного · Flash 42",source,scope),
        TruckReferenceExportRow(family,"literal","P0299","Наддув ниже заданного · Flash 65",source,scope),
        TruckReferenceExportRow(family,"literal","P0335","Цепь датчика коленвала · Flash 15",source,scope),
        TruckReferenceExportRow(family,"literal","P0336","Сигнал коленвала вне ожидаемого диапазона · Flash 15",source,scope),
        TruckReferenceExportRow(family,"literal","P0340","Цепь датчика распредвала · Flash 14",source,scope),
        TruckReferenceExportRow(family,"literal","P0341","Сигнал распредвала вне ожидаемого диапазона · Flash 14",source,scope),
        TruckReferenceExportRow(family,"literal","P0380","Электрическая цепь свечей накаливания · Flash 66",source,scope),
        TruckReferenceExportRow(family,"literal","P0381","Управление индикатором предпускового подогрева · Flash 67",source,scope),
        TruckReferenceExportRow(family,"literal","P0401","Недостаточная рециркуляция выхлопных газов · Flash 93",source,scope),
        TruckReferenceExportRow(family,"literal","P0404","Отклонение управления EGR · Flash 45",source,scope),
        TruckReferenceExportRow(family,"literal","P0409","Цепь датчика EGR · Flash 44",source,scope),
        TruckReferenceExportRow(family,"literal","P0426","Температура катализатора, канал 1 вне диапазона · Flash 143",source,scope),
        TruckReferenceExportRow(family,"literal","P0427","Температура катализатора 1 · низкий сигнал · Flash 48",source,scope),
        TruckReferenceExportRow(family,"literal","P0428","Температура катализатора 1 · высокий сигнал · Flash 48",source,scope),
        TruckReferenceExportRow(family,"literal","P042B","Температура катализатора, канал 2 вне диапазона · Flash 145",source,scope),
        TruckReferenceExportRow(family,"literal","P042C","Температура катализатора 2 · низкий сигнал · Flash 49",source,scope),
        TruckReferenceExportRow(family,"literal","P042D","Температура катализатора 2 · высокий сигнал · Flash 49",source,scope),
        TruckReferenceExportRow(family,"literal","P0500","Датчик скорости автомобиля · Flash 25",source,scope),
        TruckReferenceExportRow(family,"literal","P0502","Датчик скорости автомобиля · низкий сигнал · Flash 25",source,scope),
        TruckReferenceExportRow(family,"literal","P0503","Датчик скорости автомобиля · высокий сигнал · Flash 25",source,scope),
        TruckReferenceExportRow(family,"literal","P0560","Напряжение бортовой сети · Flash 155",source,scope),
        TruckReferenceExportRow(family,"literal","P0563","Завышенное напряжение питания · Flash 35",source,scope),
        TruckReferenceExportRow(family,"literal","P0571","Цепь выключателя тормоза · Flash 26",source,scope),
        TruckReferenceExportRow(family,"literal","P0601","Не совпала контрольная сумма памяти ЭБУ · Flash 53",source,scope),
        TruckReferenceExportRow(family,"literal","P0602","Ошибка программирования контроллера · Flash 154",source,scope),
        TruckReferenceExportRow(family,"literal","P0604","Сбой оперативной памяти · Flash 153",source,scope),
        TruckReferenceExportRow(family,"literal","P0606","Сбой процессора ЭБУ двигателя · Flash 51",source,scope),
        TruckReferenceExportRow(family,"literal","P060B","Нарушение обработки аналоговых сигналов в ЭБУ · Flash 36",source,scope),
        TruckReferenceExportRow(family,"literal","P0633","Отсутствует привязка иммобилайзера · Flash 176",source,scope),
        TruckReferenceExportRow(family,"literal","P0638","Привод дросселя вне диапазона регулирования · Flash 61",source,scope),
        TruckReferenceExportRow(family,"literal","P0641","Опорное питание датчиков, канал 1 · Flash 55",source,scope),
        TruckReferenceExportRow(family,"literal","P0650","Цепь лампы неисправности двигателя · Flash 77",source,scope),
        TruckReferenceExportRow(family,"literal","P0651","Опорное питание датчиков, канал 2 · Flash 56",source,scope),
        TruckReferenceExportRow(family,"literal","P0685","Разрыв цепи управления реле питания ECM · Flash 416",source,scope),
        TruckReferenceExportRow(family,"literal","P0687","Высокий сигнал управления реле питания ECM · Flash 416",source,scope),
        TruckReferenceExportRow(family,"literal","P0697","Опорное питание датчиков, канал 3 · Flash 57",source,scope),
        TruckReferenceExportRow(family,"literal","P1093","Пониженное давление в топливной рампе · Flash 227",source,scope),
        TruckReferenceExportRow(family,"literal","P1261","Плюсовая цепь управления форсунками группы 1 · Flash 34",source,scope),
        TruckReferenceExportRow(family,"literal","P1262","Плюсовая цепь управления форсунками группы 2 · Flash 34",source,scope),
        TruckReferenceExportRow(family,"literal","P1404","Положение EGR при закрытии или при обучении · Flash 45",source,scope),
        TruckReferenceExportRow(family,"literal","P1455","Избыточное накопление сажи · Flash 132",source,scope),
        TruckReferenceExportRow(family,"literal","P1471","Недостаточная регенерация сажевого фильтра DPD · Flash 149",source,scope),
        TruckReferenceExportRow(family,"literal","P161B","Неверный ответ иммобилайзера · Flash 179",source,scope),
        TruckReferenceExportRow(family,"literal","P1621","Сбой долговременной памяти ЭБУ · Flash 54",source,scope),
        TruckReferenceExportRow(family,"literal","P1664","Управление индикатором сервисного обслуживания · Flash 76",source,scope),
        TruckReferenceExportRow(family,"literal","P1669","Управление индикатором DPD · Flash 75",source,scope),
        TruckReferenceExportRow(family,"literal","P2122","Датчик педали 1 · низкий сигнал · Flash 121",source,scope),
        TruckReferenceExportRow(family,"literal","P2123","Датчик педали 1 · высокий сигнал · Flash 121",source,scope),
        TruckReferenceExportRow(family,"literal","P2127","Датчик педали 2 · низкий сигнал · Flash 122",source,scope),
        TruckReferenceExportRow(family,"literal","P2128","Датчик педали 2 · высокий сигнал · Flash 122",source,scope),
        TruckReferenceExportRow(family,"literal","P2138","Несогласованные сигналы двух каналов педали · Flash 124",source,scope),
        TruckReferenceExportRow(family,"literal","P2146","Цепь питания первой группы форсунок · Flash 158",source,scope),
        TruckReferenceExportRow(family,"literal","P2149","Цепь питания второй группы форсунок · Flash 159",source,scope),
        TruckReferenceExportRow(family,"literal","P215A","Несогласованность скорости автомобиля и колёс · Flash 25",source,scope),
        TruckReferenceExportRow(family,"literal","P2227","Барометрическое давление вне диапазона · Flash 71",source,scope),
        TruckReferenceExportRow(family,"literal","P2228","Барометрическое давление · низкий сигнал · Flash 71",source,scope),
        TruckReferenceExportRow(family,"literal","P2229","Барометрическое давление · высокий сигнал · Flash 71",source,scope),
        TruckReferenceExportRow(family,"literal","P242F","Ограничение потока через сажевый фильтр DPD · Flash 131",source,scope),
        TruckReferenceExportRow(family,"literal","P2452","Цепь датчика перепада давления DPD · Flash 142",source,scope),
        TruckReferenceExportRow(family,"literal","P2453","Сигнал перепада давления DPD вне диапазона · Flash 141",source,scope),
        TruckReferenceExportRow(family,"literal","P2454","Перепад давления DPD · низкий сигнал · Flash 47",source,scope),
        TruckReferenceExportRow(family,"literal","P2455","Перепад давления DPD · высокий сигнал · Flash 47",source,scope),
        TruckReferenceExportRow(family,"literal","P2456","Ошибка обученного значения датчика перепада давления DPD · Flash 47",source,scope),
        TruckReferenceExportRow(family,"literal","P2458","Продолжительность регенерации DPD · Flash 139",source,scope),
        TruckReferenceExportRow(family,"literal","P253A","Цепь датчика отбора мощности · Flash 28",source,scope),
        TruckReferenceExportRow(family,"literal","P256A","Датчик выбора оборотов холостого хода · Flash 31",source,scope),
        TruckReferenceExportRow(family,"literal","U0073","Отключение контроллера от шины связи · Flash 84",source,scope),
        TruckReferenceExportRow(family,"literal","U0101","Пропала связь с ЭБУ коробки передач · Flash 85",source,scope),
        TruckReferenceExportRow(family,"literal","U0110","Нет связи с системой управления геометрией турбины VNT · Flash 87",source,scope),
        TruckReferenceExportRow(family,"literal","U0167","Нет связи с контроллером иммобилайзера · Flash 177",source,scope)
    ) }
    private val request=Regex("""(?:(?:ISUZU|ИСУЗУ|ИСУДЗУ)(?:\s+6HK1)?|6HK1)\s+([PU][0-9A-F]{4})""")
    private val engine=Regex("""(?i)\b([46]HK1)\b""")
    private val dtc=Regex("""(?:(?:КОД|DTC|АКТИВНАЯ ·|СОХРАНЁННАЯ ·)\s+)?([PU][0-9A-F]{4})""")
    fun manual(raw:String):String?{
        val code=request.matchEntire(raw.trim().uppercase())?.groupValues?.get(1) ?: return null
        val row=rows.singleOrNull{it.code==code} ?: return null
        return "Isuzu F/G · 6HK1 · 2008–2009 · "+code+" · "+row.description+"\nСверьте исполнение двигателя."
    }
    fun fromBlock(title:String,heading:String):String? {
        val motor=engine.findAll(title).map{it.value.uppercase()}.distinct().singleOrNull() ?: return null
        val code=dtc.matchEntire(heading.trim().uppercase())?.groupValues?.get(1) ?: return null
        return if(motor=="4HK1")MiniIsuzu4HK1.fromBlock(title,code) else manual("6HK1 "+code)
    }
    fun flash(input:String):List<TruckReferenceExportRow>{
        val n=Regex("""(?:ISUZU )?6HK1 FLASH ([0-9]{1,3})""").matchEntire(input)?.groupValues?.get(1) ?: return emptyList()
        return rows.filter{it.description.endsWith(" · Flash "+n)}
    }
}
