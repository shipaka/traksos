package ru.traksos.minidiagnostic

/** Functional groups from the truck column of SAE J1587 Table 1.
 * Separate from a make/year fitment and from Volvo proprietary commands. */
internal enum class MiniJ1587Auto(val title:String) {
    ALL("Все группы"),
    DRIVE("Двигатель и трансмиссия"),
    RUNNING("Тормоза, мосты и подвеска"),
    CONTROL("Управление и электрика"),
    CAB("Кабина и приборы"),
    SAFETY("Обзор и помощь водителю"),
    BODY("Надстройка и дополнительные агрегаты"),
    TRAILER("Прицеп на линии J1708"),
    TRAIN("Автопоезд с несколькими прицепами"),
    LOAD("Взвешивание и нагрузки на оси"),
    DATA("Связь и обмен данными");

    val steps by lazy {
        Routes15.SAE.filter{this==ALL || it.profiles==name}.map{MiniDriverStep.Volvo(it.key)}
    }
    val note get()="Только для диагностической линии J1708 с протоколом J1587 и подходящим кабелем CDP+ 3200/3201. "+
        "Проверьте разъём и разводку по схеме машины. CAN и ISO 7638 для этого режима не подходят. "+
        "Пробный опрос. Состав блоков зависит от машины. Для каждого адреса сначала проверим идентификатор (PID 243), затем запросим ошибки (PID 194)."
    companion object {
        val plans by lazy { entries.filter{it!=ALL}.map{MiniDriverPlan.standard(it)} }
        val full by lazy { MiniDriverPlan.standard(ALL) }
    }
}
