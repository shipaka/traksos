package ru.traksos.minidiagnostic

import java.util.Locale

enum class BulletinFamily(val title: String, val scope: String) {
    VOLVO_US17_US20("Volvo SCR US17–US20","Северная Америка, экологические исполнения US17–US20."),
    VOLVO_ISHIFT_CD("Volvo I-Shift C/D","Североамериканский бюллетень 431-001, 11.2016; смешанные поколения C/D."),
    PACCAR_MX_NA("PACCAR MX-11 / MX-13","Бюллетень Kenworth E153, 2016, североамериканская комплектация; не переносить автоматически на DAF."),
    DETROIT_ACM_EPA10("Detroit ACM EPA10","Североамериканское исполнение EPA10; не европейский Actros."),
    DETROIT_MCM_GHG17("Detroit MCM GHG17","Североамериканская тяжёлая платформа GHG17."),
    DETROIT_CPC_GHG17("Detroit CPC GHG17","Североамериканская тяжёлая платформа GHG17."),
    KAMAZ_EDC7_BLINK("КАМАЗ Евро-3 / Bosch EDC7UC31 — блинк-коды","Таблица 1.4.8-1 опубликованной копии руководства двигателя. Только трёхчастный код лампы; не SPN/FMI, не К5."),
    WEICHAI_EDC17("Weichai WP10/WP12/WP13 Bosch EDC17","Евро-4/5 по вторичной таблице Createk. Обязательны блинк-код, P-код и SPN/FMI; сверить точный ЭБУ."),
    WEICHAI_WISE15C("Weichai WP10/WP12/WP13 WISE15C","Евро-4/5 по вторичной таблице Createk. Обязательны P-код и SPN/FMI; не переносить с EDC17."),
    SINOTRUK_MC_CHINA_VI("SINOTRUK MC11/MC13 China VI","Сервисный материал дилера, не заводская таблица; не переносить на Euro V."),
    EATON_FULLER_ADVANTAGE("Eaton Fuller Advantage · TRTS0980","Редакция 07.2024; ручной формат FC + FMI. Не считать FC номером SPN."),
    EATON_ULTRASHIFT_PLUS("Eaton UltraShift PLUS · TRTS0940","Редакция 07.2024; ручной формат FC + FMI. Не переносить на FAST или ZF."),
    NAVISTAR_SCR_IK0700079("Navistar SCR / Cummins · IK0700079","Бюллетень Navistar, ред. 14 от 20.06.2019; только указанные сочетания SPN/FMI. Номер Cummins FC приведён лишь как справочное соответствие из таблицы; не универсальная база Cummins."),
    SCANIA_EMS_S6("Scania EMS-S6 — старый формат","Вторичная таблица EMS-S6; только коды в указанном буквенно-цифровом формате, не SPN и не мигающие коды. Требуется сверка по версии ЭБУ.")
}
data class TruckBulletinCode(val family: BulletinFamily,val code: String,val description: String,val source: String)
object TruckBulletinCatalog {
    private const val VOLVO_SCR="https://static.nhtsa.gov/odi/tsbs/2020/MC-10173471-0001.pdf"
    private const val VOLVO_TRANS="https://static.nhtsa.gov/odi/tsbs/2016/MC-10110240-9999.pdf"
    private const val PACCAR="https://static.nhtsa.gov/odi/tsbs/2016/MC-10186173-9999.pdf"
    private const val DETROIT_EPA="https://static.nhtsa.gov/odi/tsbs/2014/MC-10126758-9999.pdf"
    private const val DETROIT_GHG="https://static.nhtsa.gov/odi/tsbs/2020/MC-10169699-0001.pdf"
    private const val SCANIA_S6="https://www.truckfixdiagn.com/scania/scania-ems-s6/"
    private const val KAMAZ_BLINK="https://zinref.ru/avtomobili/000_Kiiiaa-2026-02-04600_raznie_18/999-00-86_DVIGATELI_KAMAZ_EVRO_3_2022-1/005.htm"
    private const val WEICHAI="https://createk-center.ru/skhemy/shacman/kody-dvigatel-weichai"
    private const val SINOTRUK="https://www.cphtc.com/en/sys-nd/1585.html"
    val entries=listOf(
        TruckBulletinCode(BulletinFamily.VOLVO_US17_US20,"P207F-00","Контроль качества реагента DEF.",VOLVO_SCR),
        TruckBulletinCode(BulletinFamily.VOLVO_US17_US20,"P20EE-00","Недостаточная эффективность снижения NOx катализатором SCR, ряд 1.",VOLVO_SCR),
        TruckBulletinCode(BulletinFamily.VOLVO_ISHIFT_CD,"MID 130 PID 160 FMI 1","Несогласованные частоты вращения главного и промежуточного валов и скорость автомобиля; возможна несовместимость компонентов C/D.",VOLVO_TRANS),
        TruckBulletinCode(BulletinFamily.VOLVO_ISHIFT_CD,"MID 130 PID 160 FMI 2","Датчик сообщает неверное направление движения; в бюллетене рассматривается несовместимость поколений датчика.",VOLVO_TRANS),
        TruckBulletinCode(BulletinFamily.PACCAR_MX_NA,"P0087","Недостаточное давление топлива.",PACCAR),
        TruckBulletinCode(BulletinFamily.DETROIT_ACM_EPA10,"SPN 3216 FMI 3","Цепь входного датчика NOx системы SCR: высокий уровень; возможен обрыв.",DETROIT_EPA),
        TruckBulletinCode(BulletinFamily.DETROIT_ACM_EPA10,"SPN 3216 FMI 4","Цепь входного датчика NOx системы SCR: низкий уровень; возможно замыкание на массу.",DETROIT_EPA),
        TruckBulletinCode(BulletinFamily.DETROIT_MCM_GHG17,"SPN 1231 FMI 9","Сообщения от ACM не поступают.",DETROIT_GHG),
        TruckBulletinCode(BulletinFamily.DETROIT_CPC_GHG17,"SPN 625 FMI 9","Отсутствуют сообщения DM1 от ACM по PT-CAN.",DETROIT_GHG),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"3003","Одновременный сигнал педали акселератора и тормоза.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"4000","Неисправность цепи CAN внутри ЭБУ.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"3300","Некорректное или отсутствующее сообщение CAN от координатора.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"3301","Некорректное или отсутствующее сообщение CAN от координатора.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"3403","Несоответствие версии CAN между ЭБУ и координатором.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"4100","Некорректное завершение работы ЭБУ.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"4102","Неисправность цепи энергонезависимой памяти EEPROM.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.SCANIA_EMS_S6,"4101","Прерван обмен данными с EEPROM ЭБУ.",SCANIA_S6),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"1-1-1","Сбой контроля аналого-цифрового преобразования.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-2-1","Сбой одного из двух датчиков положения педали акселератора; конкретный датчик по этому коду не определяется.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-3-2","Неполадка цепи измерения атмосферного давления.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"3-3-5","Сбой цепи индикатора регулируемого ограничителя скорости.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-2-5","Несогласованность сигналов педалей тормоза и акселератора.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-3-1","Сбой цепи измерения давления наддува.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"1-2-4","Напряжение аккумуляторного питания вне допустимого диапазона.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-2-3","Сбой цепи датчика педали тормоза.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"3-3-2","Неполадка цепи индикатора холодного пуска.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"2-4-1","Сбой цепи датчика температуры охлаждающей жидкости.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"3-1-2","Неполадка цепи измерения частоты вращения вентилятора.",KAMAZ_BLINK),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"111 P0607 SPN 520201 FMI 19","Внутренний обмен данными Cy320 нарушен.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"111 P0607 SPN 522058 FMI 19","Сбой коммуникации Cy146 внутри контроллера.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"111 P060B SPN 520266 FMI 11","Погрешность АЦП контроллера вне допуска.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"112 P0643 SPN 3509 FMI 2","Неполадка первой линии питания датчиков.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"112 P0653 SPN 3510 FMI 2","Неполадка второй линии питания датчиков.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_EDC17,"112 P0699 SPN 3511 FMI 2","Неполадка третьей линии питания датчиков.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_WISE15C,"P0223 SPN 29 FMI 3","Высокий уровень сигнала второго канала акселератора.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_WISE15C,"P0222 SPN 29 FMI 4","Низкий уровень сигнала второго канала акселератора.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_WISE15C,"P250B SPN 98 FMI 2","Недостоверное измерение уровня масла.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_WISE15C,"P250D SPN 98 FMI 3","Высокий уровень сигнала датчика уровня масла.",WEICHAI),
        TruckBulletinCode(BulletinFamily.WEICHAI_WISE15C,"P250C SPN 98 FMI 4","Низкий уровень сигнала датчика уровня масла.",WEICHAI),
        TruckBulletinCode(BulletinFamily.SINOTRUK_MC_CHINA_VI,"P20DD SPN 524003 FMI 1","Недостаточное давление топлива перед узлом HCI при активной регенерации; регенерация блокируется.",SINOTRUK),
        TruckBulletinCode(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 11 FMI 12","Самопроверка выявила внутренний сбой TECU.","https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC11"),
        TruckBulletinCode(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 12 FMI 13","Контроллер не определил корректную конфигурацию КПП.","https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC12"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63 FMI 1","Переключение не завершилось; ток двигателя выбора передачи ниже ожидаемого.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63 FMI 5","Переключение не завершилось; низкий ток и обнаружен обрыв либо замыкание на массу.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63 FMI 6","Обнаружено замыкание цепи двигателя переключения на питание.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63 FMI 12","Переключение не завершилось; выявлены колебания напряжения питания TECU.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC63"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 99 FMI 12","Фактическое положение пальца переключения не соответствует заданному.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC99"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 99 FMI 14","Запрошенная передача не соответствует текущему положению механизма.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC99")
,
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3363 FMI 16","Подогрев бака DEF: параметр выше нормы, средняя степень. В таблице Cummins FC 1713.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3364 FMI 10","Качество DEF: ненормальная скорость изменения показаний. В таблице Cummins FC 4277.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3364 FMI 18","Качество DEF ниже допустимого диапазона, средняя степень. В таблице Cummins FC 3867.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3516 FMI 10","Датчик качества DEF: ненормальная скорость изменения показаний.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3516 FMI 18","Качество DEF ниже нормы, средняя степень.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 4094 FMI 31","Зафиксировано превышение предела NOx, связанное с качеством DEF.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3364 FMI 4","Цепь датчика качества DEF: низкое напряжение или замыкание на низкий потенциал. В таблице Cummins FC 1685.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.NAVISTAR_SCR_IK0700079,"SPN 3516 FMI 4","Цепь датчика качества DEF: низкое напряжение или замыкание на низкий потенциал.","https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"),
        TruckBulletinCode(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 13 FMI 8","Несоответствие запроса нейтрали по J1939 и отдельному сигнальному проводу.","https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC13"),
        TruckBulletinCode(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 13 FMI 11","TECU не получает сообщения от устройства выбора передач, связь с другими блоками сохраняется.","https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FC13"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 13 FMI 8","Несоответствие запроса нейтрали по J1939 и отдельному сигнальному проводу.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC13"),
        TruckBulletinCode(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 13 FMI 11","TECU не получает сообщения от устройства выбора передач, связь с другими блоками сохраняется.","https://productinfo.serviceranger4.com/books/TRTS0940/lang/en-us/section/TS4080FC13")
    )
    init { require(entries.distinctBy{it.family to it.code}.size==entries.size) }
    // Preserve all code components. No conversion of P-code suffixes or MID/PID to SPN.
    fun lookup(family: BulletinFamily,input: String): TruckBulletinCode? {
        if(input.length>64 || input.any { it.isISOControl() }) return null
        val normalized=input.trim().uppercase(Locale.ROOT).replace(Regex(" +")," ")
        return entries.singleOrNull { it.family==family && it.code==normalized }
    }
}
