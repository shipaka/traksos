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
    private const val CONTINENTAL = "https://assets-7484b3de52.cdn.insitecloud.net/fc583fbfe88f5a2/A2C3983940001_PGN_List.pdf"
    private const val CANBOAT = "https://canboat.github.io/canboat/canboat-j1939.html"
    private const val FMS = "https://www.fms-standard.com/Bus/down_load/fms%20document_v_05_vers.24.11.2023.pdf"
    private fun continental(n: Int, label: String, system: TruckSystem) =
        TruckSpnReference(n,label,system,CONTINENTAL,"OceanLink 2017, стр. 30; обозначение J1939, не профиль грузового ЭБУ.")
    private fun common(n: Int, label: String, system: TruckSystem) =
        TruckSpnReference(n,label,system,CANBOAT,"Открытая справочная реализация J1939; сверить редакцию и документацию ЭБУ.")
    private fun fms(n: Int, label: String, system: TruckSystem, page: Int) =
        TruckSpnReference(n,label,system,FMS,"FMS v05 (24.11.2023), стр. "+page+
            "; только обозначение сигнала, конфигурация зависит от изготовителя; доступность PDF требует перепроверки.")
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
        emissions(4364,"Эффективность преобразования SCR"),
        continental(92,"Нагрузка двигателя при текущей частоте вращения",TruckSystem.ENGINE),
        continental(109,"Давление охлаждающей жидкости",TruckSystem.ENGINE),
        continental(183,"Текущий расход топлива",TruckSystem.ENGINE),
        continental(189,"Номинальная частота вращения двигателя",TruckSystem.ENGINE),
        continental(247,"Наработка двигателя",TruckSystem.ENGINE),
        continental(513,"Фактический крутящий момент двигателя, %",TruckSystem.ENGINE),
        continental(167,"Напряжение системы зарядки",TruckSystem.BODY),
        continental(127,"Давление масла КПП",TruckSystem.TRANSMISSION),
        common(157,"Давление топлива в рампе 1",TruckSystem.ENGINE),
        common(164,"Управляющее давление впрыска топлива",TruckSystem.ENGINE),
        common(174,"Температура топлива 1",TruckSystem.ENGINE),
        common(176,"Температура масла турбокомпрессора",TruckSystem.ENGINE),
        fms(1087,"Давление воздуха в рабочем тормозном контуре 1",TruckSystem.BRAKES,25),
        fms(1088,"Давление воздуха в рабочем тормозном контуре 2",TruckSystem.BRAKES,25),
        fms(1725,"Давление в пневмобаллоне передней оси слева",TruckSystem.SUSPENSION,57),
        fms(1726,"Давление в пневмобаллоне передней оси справа",TruckSystem.SUSPENSION,57),
        fms(1727,"Давление в пневмобаллоне задней оси слева",TruckSystem.SUSPENSION,57),
        fms(1728,"Давление в пневмобаллоне задней оси справа",TruckSystem.SUSPENSION,57)
    )
    private val bySpn = entries.associateBy { it.spn }
    fun find(spn: Int): TruckSpnReference? = bySpn[spn]
    fun note(spn: Int?): String? = spn?.let(::find)?.let {
        "Справочный параметр: "+it.scope+" Источник: "+it.source
    }
}
