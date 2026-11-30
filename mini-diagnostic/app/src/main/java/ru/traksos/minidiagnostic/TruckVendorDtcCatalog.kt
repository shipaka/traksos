package ru.traksos.minidiagnostic

enum class TruckVendorFamily(val title: String, val source: String, val scope: String) {
    WABCO_MBSP("WABCO mBSP ABS / ESC",
        "https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/abs_maintenance_manuals_/MM1719_web.pdf",
        "MM1719, редакция 05-2020, североамериканское руководство; не универсальная таблица EBS."),
    WABCO_OPTIRIDE_12V("WABCO OptiRide ECAS CAN2 — 12 В",
        "https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/air_suspension_maintenance_manuals/MM1315_web_2.pdf",
        "MM1315, 05-2020, таблица 12 В; не переносить на 24 В или прицепы."),
    MAN_KNORR_EBS5("MAN / Knorr EBS 5",
        "https://td-truck.ru/ebs-5-knorr-kody-neispravnostey-bloka-upravleniya-elektronnoy-tormoznoy-sistemoy-man/",
        "Вторичный справочник техцентра; требует сверки с документацией MAN/Knorr конкретной ревизии.")
}
data class TruckVendorDtc(val family: TruckVendorFamily,val spn:Int,val fmi:Int,val sid:Int?,val description:String)

// Manual reference lookup, never inferred from vehicle maker, SAE address or generic FMI.
object TruckVendorDtcCatalog {
    private fun abs(spn:Int,fmi:Int,description:String)=TruckVendorDtc(TruckVendorFamily.WABCO_MBSP,spn,fmi,null,description)
    private fun ecas(fmi:Int,description:String)=TruckVendorDtc(TruckVendorFamily.WABCO_OPTIRIDE_12V,274430,fmi,254,description)
    private fun knorr(spn:Int,fmi:Int,description:String)=TruckVendorDtc(TruckVendorFamily.MAN_KNORR_EBS5,spn,fmi,null,description)
    val entries = listOf(
        abs(789,1,"Передний левый датчик скорости: слишком слабый сигнал; возможен увеличенный зазор."),
        abs(789,3,"Передний левый датчик скорости: высокое напряжение или замыкание на плюс."),
        abs(789,4,"Передний левый датчик скорости: низкое напряжение или замыкание на массу."),
        abs(789,5,"Передний левый датчик скорости: малый ток или обрыв."),
        abs(789,6,"Передний левый датчик скорости: повышенный ток; проверить цепь."),
        abs(789,7,"Передний левый датчик скорости: механическая неисправность сигнала зубчатого кольца."),
        abs(789,8,"Передний левый датчик скорости: ненормальная частота сигнала."),
        abs(789,11,"Передний левый датчик скорости: причина неисправности не установлена."),
        abs(799,5,"Клапан модуляции давления промежуточной оси слева: малый ток или обрыв."),
        abs(800,3,"Клапан модуляции давления промежуточной оси справа: повышенное напряжение."),
        abs(800,4,"Клапан модуляции давления промежуточной оси справа: пониженное напряжение."),
        abs(800,5,"Клапан модуляции давления промежуточной оси справа: малый ток или обрыв."),
        abs(801,3,"Реле управления ретардером: высокое напряжение или замыкание на плюс."),
        abs(801,4,"Реле управления ретардером: низкое напряжение или замыкание на массу."),
        abs(801,5,"Реле управления ретардером: малый ток или обрыв."),
        ecas(2,"Внутренний сбой контроллера ECAS: недостоверные данные."),
        ecas(11,"Внутренняя неисправность ECAS: характер не установлен."),
        ecas(12,"Внутренняя неисправность контроллера ECAS."),
        knorr(932,5,"Левый впускной клапан регулировки давления: замыкание на массу."),
        knorr(932,6,"Левый впускной клапан регулировки давления: замыкание на питание."),
        knorr(932,7,"Левый впускной клапан регулировки давления: замыкание."),
        knorr(932,10,"Левый впускной клапан регулировки давления: обрыв."),
        knorr(933,5,"Правый впускной клапан регулировки давления: замыкание на массу."),
        knorr(933,6,"Правый впускной клапан регулировки давления: замыкание на питание."),
        knorr(933,7,"Правый впускной клапан регулировки давления: замыкание."),
        knorr(933,10,"Правый впускной клапан регулировки давления: обрыв.")
    )
    fun lookup(family:TruckVendorFamily,spn:Int,fmi:Int,sid:Int?):TruckVendorDtc? =
        entries.singleOrNull { it.family==family && it.spn==spn && it.fmi==fmi && it.sid==sid }
}
