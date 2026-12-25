package ru.traksos.minidiagnostic

/** Separate manual editions. No raw DTC conversion or automatic identification. */
internal object TrailerOptiTirePlcReference {
    const val OPTITIRE_SOURCE="https://www.wabco-customercentre.com/catalog/docs/8151302603.pdf#page=58"
    const val PLC_SOURCE="https://www.haldex.com/globalassets/north-america/documents/abs/l20293.pdf#page=3"
    private val opti=mapOf(
        "639" to "Связь CAN (замыкание или состояние bus-off)",
        "927" to "Дополнительная предупредительная лампа 2",
        "928" to "Основная предупредительная лампа 1",
        "929" to "Сведения о шинах невозможно оценить",
        "1121" to "Данные сети CAN",
        // Explicit printed group endpoints only. No generated range or wheel position.
        "3054" to "Давление шины (указанная граница группы)",
        "3154" to "Утечка воздуха в шине или вентиле (указанная граница группы)",
        "3500" to "Отклонение давления шин (указанная граница группы)"
    )
    private val aux=mapOf("31" to "1 (выход)","32" to "2 (выход)","33" to "3 (вход)",
        "34" to "4 (вход)","35" to "5 (вход)")
    private const val AUX_CONDITION="Обрыв цепи или подключение дополнительного устройства без соответствующей настройки. Согласно этой редакции, само событие не включает лампы ABS; это не подтверждает исправность тормозов."
    fun lookup(edition:DisplayReferenceEdition,code:String):DisplayLookup?=when(edition){
        DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020 -> opti[code]?.let{
            DisplayLookup(it,null,OPTITIRE_SOURCE,false)
        }
        DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021 -> if(code=="23")
            DisplayLookup("Колёсный датчик скорости S2A (синий канал)","Нестабильный выходной сигнал при движении; экранный код, не SPN/FMI.",PLC_SOURCE,true) else null
        DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021 -> aux[code]?.let{
            DisplayLookup("Дополнительный цифровой канал "+it,AUX_CONDITION,PLC_SOURCE,true)
        }
        else -> null
    }
    fun supports(edition:DisplayReferenceEdition)=edition in setOf(
        DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020,
        DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021,
        DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021)
    fun scope(edition:DisplayReferenceEdition)=when(edition){
        DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020 -> "Отдельная система контроля шин OptiTire, не тормозной ЭБУ. Только отдельные поля дисплея; границы групп не устанавливают промежуточные номера или расположение колеса."
        DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021,DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021 -> "Североамериканская редакция PLC Select. Не переносить на европейские EB+, U-ABS или другие поколения."
        else -> ""
    }
    fun keys(edition:DisplayReferenceEdition)=when(edition){
        DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020 -> opti.keys
        DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021 -> setOf("23")
        DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021 -> aux.keys
        else -> emptySet()
    }
}
