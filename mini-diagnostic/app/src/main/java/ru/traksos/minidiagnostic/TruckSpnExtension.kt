package ru.traksos.minidiagnostic

data class TruckSpnReference(val spn: Int, val label: String, val system: TruckSystem,
    val source: String, val scope: String)

// Parameter labels from public technical publications, not manufacturer-specific DTC diagnoses.
// Keep wheel positions and equipment-specific conclusions out of generic output.
object TruckSpnExtension {
    private const val EATON = "https://www.eaton.com/content/dam/eaton-cummins/products/fulleradvantageautomated/ecjv-fuller-advantage-automated-transmission-installation-guide-trig0980-en-us.pdf"
    private const val WABCO = "https://www.wabco-customercentre.com/catalog/docs/mm1719_web.pdf"
    private const val DEERE = "https://techcomm.kohler.com/techcomm/pdf/tp6985.pdf"
    private const val TRANSMISSION_SCOPE = "Eaton TRIG0980, таблица ETC1/ETC2; только обозначение параметра."
    private const val BRAKE_SCOPE = "WABCO MM1719, таблица SPN/FMI; положение датчика сверять по конкретному ЭБУ."
    private const val EMISSIONS_SCOPE = "Руководство OEM 4.5L, таблица SPN; обозначение параметра, не грузовой профиль."
    private fun trans(n: Int, label: String) = TruckSpnReference(n,label,TruckSystem.TRANSMISSION,EATON,TRANSMISSION_SCOPE)
    private fun brake(n: Int) = TruckSpnReference(n,"Датчик скорости колеса ABS (позицию уточнить)",TruckSystem.BRAKES,WABCO,BRAKE_SCOPE)
    private fun emissions(n: Int, label: String) = TruckSpnReference(n,label,TruckSystem.AFTERTREATMENT,DEERE,EMISSIONS_SCOPE)
    val entries = listOf(
        trans(161,"Частота вращения первичного вала КПП"),
        trans(162,"Запрошенный диапазон КПП"),
        trans(163,"Текущий диапазон КПП"),
        trans(191,"Частота вращения выходного вала КПП"),
        trans(523,"Текущая передача"),
        trans(524,"Выбранная передача"),
        trans(526,"Фактическое передаточное отношение"),
        trans(560,"Состояние соединения трансмиссии с приводом"),
        trans(574,"Переключение передачи в процессе"),
        brake(789),brake(790),brake(791),brake(792),
        emissions(3226,"NOx после SCR"),
        emissions(3246,"Температура на выходе DPF"),
        emissions(3251,"Перепад давления на DPF"),
        emissions(3361,"Сигнал дозатора реагента DEF"),
        emissions(3719,"Расчётное накопление сажи DPF"),
        emissions(3720,"Расчётное накопление золы DPF"),
        emissions(4334,"Давление на выходе дозатора DEF"),
        emissions(4360,"Температура на входе SCR"),
        emissions(4363,"Температура на выходе SCR"),
        emissions(4364,"Эффективность преобразования SCR")
    )
    private val bySpn = entries.associateBy { it.spn }
    fun find(spn: Int): TruckSpnReference? = bySpn[spn]
    fun note(spn: Int?): String? = spn?.let(::find)?.let {
        "Справочный параметр: "+it.scope+" Источник: "+it.source
    }
}
