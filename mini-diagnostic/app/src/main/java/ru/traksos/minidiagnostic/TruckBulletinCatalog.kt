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
        TruckBulletinCode(BulletinFamily.KAMAZ_EDC7_BLINK,"3-1-2","Неполадка цепи измерения частоты вращения вентилятора.",KAMAZ_BLINK)
    )
    // Preserve all code components. No conversion of P-code suffixes or MID/PID to SPN.
    fun lookup(family: BulletinFamily,input: String): TruckBulletinCode? {
        if(input.length>64 || input.any { it.isISOControl() }) return null
        val normalized=input.trim().uppercase(Locale.ROOT).replace(Regex(" +")," ")
        return entries.singleOrNull { it.family==family && it.code==normalized }
    }
}
