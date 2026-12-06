package ru.traksos.minidiagnostic

// Selected factual assignments from WIS GF54.21-W-0018-01F (2019), public text mirror.
// No connector-face orientation, wire colours or verified bench measurement. No probing instructions.
internal data class MercedesAsamPin(val connector:String,val cavities:Int,val pin:Int,val purpose:String)
internal object MercedesAsamReference {
    const val source="https://emdi.app/fi/documents/gf5421w001801f"
    const val locationSource="https://emdi.app/fi/documents/gf5421w0018a"
    const val scope="A7 ASAM: BM 963 V2B/V2F; BM 964 V2J/V3L, поколение 5. Сверить VIN, код комплектации, маркировку, актуальную WIS и рисунок со стороны контактов."
    const val caution="Назначения из текстовой копии WIS. Не заводская карта измерений; не подавать питание на контакты. 5 В импульсное не равно постоянному 5 В."
    fun candidate(maker:String?,model:String?)=maker=="Mercedes-Benz" && model in setOf("Actros 5","Arocs","Actros L","Actros")
    val pins=listOf(
        MercedesAsamPin("X1",40,9,"CAN кабины L"),
        MercedesAsamPin("X1",40,19,"CAN кабины H"),
        MercedesAsamPin("X1",40,10,"CAN салона резерв H"),
        MercedesAsamPin("X1",40,20,"CAN салона резерв L"),
        MercedesAsamPin("X1",40,18,"LIN2 датчик дождя/света: 12 В"),
        MercedesAsamPin("X1",40,27,"LIN2 датчик дождя/света: сигнал"),
        MercedesAsamPin("X1",40,30,"LIN2 датчик дождя/света: масса"),
        MercedesAsamPin("X5.1",1,1,"BAT питание 1"),
        MercedesAsamPin("X6.1",1,1,"GND силовая масса"),
        MercedesAsamPin("X7.1",1,1,"BAT питание 2"),
        MercedesAsamPin("X9",6,5,"BAT питание 3"),
        MercedesAsamPin("X10",52,8,"Признак ABS прицепа"),
        MercedesAsamPin("X10",52,10,"Обратная связь стояночного тормоза"),
        MercedesAsamPin("X10",52,11,"D+ генератора"),
        MercedesAsamPin("X10",52,22,"Питание датчиков износа, импульсное 5 В"),
        MercedesAsamPin("X10",52,23,"Масса датчиков износа/температуры"),
        MercedesAsamPin("X10",52,24,"Износ передняя ось 1 справа"),
        MercedesAsamPin("X10",52,25,"Износ передняя ось 1 слева"),
        MercedesAsamPin("X10",52,29,"Износ задняя ось 2 слева"),
        MercedesAsamPin("X10",52,30,"Износ задняя ось 1 слева"),
        MercedesAsamPin("X10",52,33,"Износ задняя ось 2 справа"),
        MercedesAsamPin("X10",52,35,"Сигнал температуры КПП"),
        MercedesAsamPin("X10",52,37,"Уровень топлива B39 сигнал"),
        MercedesAsamPin("X10",52,38,"Уровень топлива B39 масса"),
        MercedesAsamPin("X10",52,43,"Износ задняя ось 1 справа"),
        MercedesAsamPin("X10",52,49,"Износ передняя ось 2 справа"),
        MercedesAsamPin("X10",52,51,"Износ передняя ось 2 слева"),
        MercedesAsamPin("X11",52,5,"Аналоговый канал 26 сигнал"),
        MercedesAsamPin("X11",52,7,"Аналоговый канал 26 BAT"),
        MercedesAsamPin("X11",52,21,"Аналоговый канал 26 GND"),
        MercedesAsamPin("X11",52,29,"CLCS Low датчик высоты 1 сигнал"),
        MercedesAsamPin("X11",52,34,"CLCS Low датчик высоты 2 сигнал"),
        MercedesAsamPin("X12",40,3,"LIN5 жалюзи радиатора 12 В"),
        MercedesAsamPin("X12",40,8,"LIN5 жалюзи радиатора сигнал"),
        MercedesAsamPin("X12",40,9,"LIN5 жалюзи радиатора GND"),
        MercedesAsamPin("X12",40,18,"LIN2 датчик АКБ"),
        MercedesAsamPin("X12",40,19,"LIN2 генератор"),
        MercedesAsamPin("X12",40,21,"CAN3 наружная H"),
        MercedesAsamPin("X12",40,22,"CAN3 наружная L"),
        MercedesAsamPin("X12",40,24,"Питание датчика хода CLCS Low"),
        MercedesAsamPin("X12",40,28,"LIN2 генератор GND")
    )
}
