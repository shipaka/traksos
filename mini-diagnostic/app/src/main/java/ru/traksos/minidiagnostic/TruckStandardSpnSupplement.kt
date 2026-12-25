package ru.traksos.minidiagnostic

// Independent Russian signal names from public OEM documents. No OEM failure
// descriptions, fault thresholds, diagnostic routines or implied ECU coverage.
internal object TruckStandardSpnSupplement {
    private const val NHTSA = "https://static.nhtsa.gov/odi/tsbs/"
    private const val PERKINS = "https://dmiinternational.com/wp-content/uploads/2020/04/1127234-PERKINS-1200F-Electronic-AI-Manual-TPD1836.pdf"
    private const val SCOPE = "Только обозначение параметра J1939; не причина отказа и не подтверждение совместимости блока."
    private val engine = TruckSystem.ENGINE
    private val exhaust = TruckSystem.AFTERTREATMENT
    private val brakes = TruckSystem.BRAKES
    private fun oem(n: Int, label: String, system: TruckSystem, pdf: String, page: Int, unit: String? = null) =
        TruckSpnReference(n, label, system, NHTSA+pdf+"#page="+page, SCOPE, unit)
    private fun perkins(n: Int, label: String, system: TruckSystem, page: Int, unit: String? = null) =
        TruckSpnReference(n, label, system, PERKINS+"#page="+page,
            "Perkins TPD1836 (1200F), лист PDF "+page+". "+SCOPE, unit)

    val entries = listOf(
        oem(2659,"Массовый расход рециркулируемых газов EGR",engine,"2018/MC-10157978-9999.pdf",1),
        oem(2791,"Управление клапаном EGR",engine,"2013/SB-10054408-7306.pdf",1),
        oem(4335,"Давление воздуха в контуре дозирования DEF",exhaust,"2014/MC-10119522-9999.pdf",2),
        oem(793,"Датчик скорости колеса ABS (позицию уточнить)",brakes,"2022/MC-10208500-0001.pdf",44),
        oem(794,"Датчик скорости колеса ABS (позицию уточнить)",brakes,"2022/MC-10208500-0001.pdf",44),
        oem(795,"Клапан регулирования тормозного давления ABS (позицию уточнить)",brakes,"2017/MC-10116237-9999.pdf",30),
        oem(801,"Реле управления ретардером",brakes,"2022/MC-10208812-0001.pdf",61),
        oem(168,"Напряжение аккумуляторного питания",TruckSystem.BODY,"2022/MC-10208500-0001.pdf",42),
        oem(706,"Признак обнаружения ABS прицепа",brakes,"2022/MC-10208814-0001.pdf",19),
        oem(707,"Рабочее состояние ABS прицепа",brakes,"2022/MC-10208814-0001.pdf",19),
        oem(1799,"Режим дистанции адаптивного круиз-контроля",TruckSystem.VEHICLE_CONTROL,"2022/MC-10208814-0001.pdf",19),
        oem(512,"Запрошенный водителем крутящий момент двигателя",engine,"2025/MC-11014880-0001.pdf",5,"%"),
        oem(514,"Номинальный момент трения двигателя",engine,"2023/MC-10235737-0001.pdf",21,"%"),
        oem(1079,"Питание датчиков",engine,"2017/MC-10115431-9999.pdf",1),
        TruckSpnReference(3250,"Температура газов в промежуточной точке нейтрализации (уточнить по ЭБУ)",exhaust,
            "https://class8truckparts.com/media/file/PV776-88969578.pdf#page=13",
            "Volvo Group 28: промежуточная температура DPF; Detroit 528-13 (https://static.nhtsa.gov/odi/tsbs/2013/MC-10142369-9999.pdf#page=2): выход DOC. "+SCOPE,"°C"),
        perkins(515,"Заданная частота вращения двигателя",engine,229,"об/мин"),
        perkins(172,"Температура впускного воздуха",engine,229,"°C"),
        perkins(3242,"Температура газов на входе DPF",exhaust,229,"°C"),
        perkins(2630,"Температура воздуха после охладителя наддува",engine,230,"°C"),
        perkins(3509,"Напряжение питания датчиков 1",engine,230,"В"),
        perkins(3510,"Напряжение питания датчиков 2",engine,230,"В"),
        perkins(4765,"Температура газов на входе DOC",exhaust,231,"°C"),
        perkins(235,"Суммарная наработка двигателя на холостом ходу",engine,231,"ч"),
        perkins(236,"Расход топлива за всё время работы на холостом ходу",engine,231,"л"),
        perkins(1188,"Положение привода перепускного клапана турбины",engine,232,"%"),
        perkins(29,"Положение педали акселератора 2",engine,234,"%"),
        perkins(986,"Запрошенная скорость вентилятора",engine,235,"%"),
        perkins(898,"Запрошенная частота вращения двигателя",engine,235,"об/мин")
    )
}
