package ru.traksos.minidiagnostic

data class TruckSpnReference(val spn: Int, val label: String, val system: TruckSystem,
    val source: String, val scope: String, val unit: String? = null)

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
    private const val FMS_TRUCK = "https://www.fms-standard.com/Truck/down_load/fms%20document_v_05_vers.24.11.2023.pdf"
    private const val DEF_BULLETIN = "https://static.nhtsa.gov/odi/tsbs/2019/MC-10162033-0001.pdf#page=1"
    private fun truckFms(n:Int,label:String,system:TruckSystem,page:Int)=
        TruckSpnReference(n,label,system,FMS_TRUCK+"#page="+page,
            "FMS v05, 24.11.2023, обзор сигналов грузовиков, стр. "+page+
            "; только название параметра, не описание DTC или подтверждение доступа к сигналу.")
    private fun defBulletin(n:Int,label:String)=TruckSpnReference(n,label,TruckSystem.AFTERTREATMENT,DEF_BULLETIN,
        "Navistar IK0700079, ред. 14 (2019), стр. 1; обозначение SPN в бюллетене, применимость конкретного двигателя требует проверки. Не переносить заводские номера FC.")
    private val sourceEntries = listOf(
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
        fms(1728,"Давление в пневмобаллоне задней оси справа",TruckSystem.SUSPENSION,57),
        truckFms(250,"Суммарный расход топлива двигателя",TruckSystem.ENGINE,72),
        truckFms(96,"Уровень топлива 1",TruckSystem.ENGINE,72),
        truckFms(38,"Уровень топлива 2",TruckSystem.ENGINE,72),
        truckFms(917,"Пробег автомобиля повышенной точности",TruckSystem.BODY,72),
        truckFms(184,"Мгновенная топливная экономичность",TruckSystem.ENGINE,72),
        truckFms(5054,"Суммарный расход топлива двигателя повышенной точности",TruckSystem.ENGINE,72),
        truckFms(521,"Положение педали тормоза",TruckSystem.BRAKES,72),
        truckFms(5837,"Тип топлива",TruckSystem.ENGINE,72),
        truckFms(1040,"Суммарный расход газообразного топлива",TruckSystem.ENGINE,72),
        truckFms(900,"Режим крутящего момента ретардера",TruckSystem.BRAKES,72),
        truckFms(520,"Фактический крутящий момент ретардера, %",TruckSystem.BRAKES,72),
        truckFms(1716,"Выбранная степень торможения недвигательным ретардером",TruckSystem.BRAKES,72),
        truckFms(582,"Нагрузка на ось",TruckSystem.SUSPENSION,72),
        truckFms(241,"Давление в шине",TruckSystem.BODY,72),
        truckFms(8428,"Расчётный запас хода на оставшемся топливе",TruckSystem.ENGINE,72),
        truckFms(598,"Выключатель сцепления",TruckSystem.TRANSMISSION,73),
        truckFms(597,"Выключатель педали тормоза",TruckSystem.BRAKES,73),
        truckFms(595,"Активность круиз-контроля",TruckSystem.ENGINE,73),
        truckFms(976,"Состояние коробки отбора мощности",TruckSystem.TRANSMISSION,73),
        truckFms(70,"Выключатель стояночного тормоза",TruckSystem.BRAKES,73),
        truckFms(527,"Состояние круиз-контроля",TruckSystem.ENGINE,73),
        truckFms(914,"Пробег до технического обслуживания",TruckSystem.BODY,73),
        truckFms(3948,"Признак включения хотя бы одной коробки отбора мощности",TruckSystem.TRANSMISSION,73),
        truckFms(1760,"Полная масса автопоезда",TruckSystem.SUSPENSION,73),
        defBulletin(3363,"Подогрев бака реагента DEF"),
        defBulletin(3364,"Качество реагента DEF"),
        defBulletin(3516,"Датчик качества реагента DEF / концентрация"),
        defBulletin(4094,"Превышение предела NOx в связи с качеством DEF")
    ) + TruckStandardSpnSupplement.entries
    private val sourceIds = sourceEntries.map { it.spn }.toSet()
    private val existingEntries = sourceEntries + TruckSpnSignalCrossReference.entries.filterNot {
        it.spn in sourceIds || TruckStandardReference.hasBaseSpn(it.spn)
    }
    private val existingIds = existingEntries.map { it.spn }.toSet()
    private val priorEntries = existingEntries + TruckCanboatSpnReference.entries.filterNot {
        it.spn in existingIds || TruckStandardReference.hasBaseSpn(it.spn)
    }
    private val priorIds = priorEntries.map { it.spn }.toSet()
    private val catalog = priorEntries + TruckOemSpnReference.entries.filterNot {
        it.spn in priorIds || TruckStandardReference.hasBaseSpn(it.spn)
    }
    private val additional=mapOf(
        233 to "Номер тягача в парке",
        237 to "Идентификационный номер автомобиля",
        244 to "Пробег за поездку",
        586 to "Марка изготовителя",
        587 to "Модель",
        588 to "Серийный номер двигателя",
        965 to "Число полей идентификации ПО",
        1634 to "Контрольное число калибровки",
        1635 to "Идентификатор калибровки",
        1856 to "Выключатель ремня безопасности",
        2795 to "Положение привода изменяемой геометрии турбины 1",
        2796 to "Включение полного привода 4×4",
        2874 to "Переключатель ближнего и дальнего света",
        2876 to "Переключатель указателей поворота",
        3301 to "Длительность работы двигателя",
        3700 to "Статус активной регенерации сажевого фильтра",
        5079 to "Команда красного индикатора остановки двигателя",
        5919 to "Напряжение высоковольтной батареи",
        5920 to "Ток высоковольтной батареи",
        7315 to "Состояние зажигания",
        7426 to "Время до ограничения крутящего момента первой ступени"
    )
    private val known=catalog.map{it.spn}.toSet()
    val entries=catalog+additional.filterKeys{it !in known && !TruckStandardReference.hasBaseSpn(it)}.map{(n,label)->
        TruckSpnReference(n,label,when(n){
            2795,3301,5079 -> TruckSystem.ENGINE
            3700,7426 -> TruckSystem.AFTERTREATMENT
            else -> TruckSystem.UNKNOWN
        },"https://pui-gps.atlassian.net/wiki/spaces/KB/pages/10184196100/Vehicle%2BData%2BParameters%2Bfor%2BJ1587%2BJ1939%2Band%2BJ1979",
        "PUI · J1939 · название поля, не причина отказа. Сверьте применимость к автомобилю.")
    }
    private val bySpn = entries.associateBy { it.spn }
    init { require(bySpn.size==entries.size) }
    fun find(spn: Int): TruckSpnReference? = bySpn[spn]
    fun note(spn: Int?): String? = spn?.let(::find)?.let {
        "Справочный параметр: "+it.scope+(it.unit?.let { u -> " Единица параметра: "+u+"." } ?: "")+" Источник: "+it.source
    }
}
