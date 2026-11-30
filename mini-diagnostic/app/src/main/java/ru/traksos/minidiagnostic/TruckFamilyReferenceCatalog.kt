package ru.traksos.minidiagnostic

enum class TruckReferenceType { CONTROL_UNIT_NAME, POWERTRAIN_FAMILY, SERVICE_CODE_EXAMPLE }
data class TruckFamilyReference(val id: String, val maker: String, val families: Set<String>,
    val system: TruckSystem, val name: String, val type: TruckReferenceType,
    val scope: String, val source: String)

// A documented component name is not an ECU identification signature or a verified diagnostic route.
// Empty families means manufacturer-level reference only, never automatic model selection.
object TruckFamilyReferenceCatalog {
    private const val VOLVO = "https://www.volvotrucks.com/en-en/news-stories/press-releases/2021/mar/volvo-trucks-i-shift-transmission-technology.html"
    private const val MAN_TGX = "https://www.man.eu/global/en/truck/all-models/the-man-tgx/equipment/tgx-equipment.html"
    private const val MAN_TGS = "https://www.man.eu/global/en/truck/all-models/the-man-tgs/maximum-efficiency-made-easy.html"
    private const val SCANIA = "https://www.scania.com/uk/en/home/products/trucks/r-series/r-series-specifications.html"
    private const val MB = "https://www.ulasimmotorlu.mercedes-benz-trucks.com/int/en/business-and-services/digital-services/digital-services.html"
    private const val RENAULT = "https://sacom.renault-trucks.com/en/optionsheet/4114"
    private const val DAF = "https://startthefuture.daf.com/en-us/efficiency"
    private const val VOLVO_NA = "https://static.nhtsa.gov/odi/tsbs/2021/MC-10186467-0001.pdf"
    val entries = listOf(
        TruckFamilyReference("volvo-ishift","Volvo",setOf("FH","FM","FMX"),TruckSystem.TRANSMISSION,
            "I-Shift",TruckReferenceType.POWERTRAIN_FAMILY,"Публикация 2021 года; сверить конкретное исполнение КПП.",VOLVO),
        TruckFamilyReference("man-tipmatic-tgx","MAN",setOf("TGX"),TruckSystem.TRANSMISSION,
            "TipMatic",TruckReferenceType.POWERTRAIN_FAMILY,"Оснащение TGX; точная ревизия не установлена.",MAN_TGX),
        TruckFamilyReference("man-tipmatic-tgs","MAN",setOf("TGS"),TruckSystem.TRANSMISSION,
            "TipMatic 14",TruckReferenceType.POWERTRAIN_FAMILY,"Вариант с силовой линией D30; не все TGS.",MAN_TGS),
        TruckFamilyReference("scania-opticruise","Scania",setOf("R"),TruckSystem.TRANSMISSION,
            "Opticruise G25 / G33 / G38",TruckReferenceType.POWERTRAIN_FAMILY,"Современная линейка R; не все годы.",SCANIA),
        TruckFamilyReference("mb-powershift","Mercedes-Benz",setOf("Actros"),TruckSystem.TRANSMISSION,
            "PowerShift 3",TruckReferenceType.POWERTRAIN_FAMILY,"Пример Actros L 1855 LS, поколение 5.",
            "https://www.mercedes-benz-trucks.com/int/en/events/iaa/all-vehicles/actros-l-1855-ls-4x2.html"),
        TruckFamilyReference("mb-mcm","Mercedes-Benz",emptySet(),TruckSystem.ENGINE,
            "MCM",TruckReferenceType.CONTROL_UNIT_NAME,"Упоминается в перечне поддерживаемых блоков OTA; точная модель не установлена.",MB),
        TruckFamilyReference("mb-acm","Mercedes-Benz",emptySet(),TruckSystem.AFTERTREATMENT,
            "ACM",TruckReferenceType.CONTROL_UNIT_NAME,"Перечень блоков OTA, без утверждения о конкретном поколении.",MB),
        TruckFamilyReference("mb-tcm","Mercedes-Benz",emptySet(),TruckSystem.TRANSMISSION,
            "TCM",TruckReferenceType.CONTROL_UNIT_NAME,"Перечень блоков OTA, без утверждения о конкретном поколении.",MB),
        TruckFamilyReference("renault-tecu","Renault Trucks",emptySet(),TruckSystem.TRANSMISSION,
            "TECU · Optidriver AT 2812",TruckReferenceType.CONTROL_UNIT_NAME,"Блок управления КПП в описании AT 2812; модель ТС проверить.",RENAULT),
        TruckFamilyReference("renault-gcu","Renault Trucks",emptySet(),TruckSystem.TRANSMISSION,
            "GCU · Optidriver AT 2812",TruckReferenceType.CONTROL_UNIT_NAME,"Блок управления переключением в AT 2812; модель ТС проверить.",RENAULT),
        TruckFamilyReference("daf-traxon","DAF",setOf("XF","XG","XG+"),TruckSystem.TRANSMISSION,
            "TraXon",TruckReferenceType.POWERTRAIN_FAMILY,"Новое поколение XF/XG/XG+; точный контроллер не установлен.",DAF),
        TruckFamilyReference("daf-mx","DAF",setOf("XF","XG","XG+"),TruckSystem.ENGINE,
            "PACCAR MX",TruckReferenceType.POWERTRAIN_FAMILY,"Семейство двигателей нового поколения XF/XG/XG+; не артикул ECU.",DAF)
    )
    fun modelReferences(maker: String, family: String, system: TruckSystem) =
        entries.filter { it.maker==maker && family in it.families && it.system==system }
    fun manufacturerReferences(maker: String, system: TruckSystem) =
        entries.filter { it.maker==maker && it.families.isEmpty() && it.system==system }

    // Public US/Canada bulletin example only; do not attach to European FH/FM by name.
    val northAmericaVolvoExamples = listOf(
        TruckFamilyReference("volvo-na-p114b00","Volvo",emptySet(),TruckSystem.ENGINE,
            "P114B00 — нарушена связь между контроллерами двигателя и наддува",
            TruckReferenceType.SERVICE_CODE_EXAMPLE,"Снимок PTT в бюллетене SNV21-001, рынок США/Канада. Не универсальный DTC.",VOLVO_NA),
        TruckFamilyReference("volvo-na-p1055","Volvo",emptySet(),TruckSystem.BRAKES,
            "MID 136 SID 55 FMI 2 / P1055 — пример, связанный с резервным выключателем тормоза",
            TruckReferenceType.SERVICE_CODE_EXAMPLE,"Бюллетень Volvo Chassis, опубликованный NHTSA в 2022; проверять применимость.",
            "https://static.nhtsa.gov/odi/tsbs/2022/MC-10207041-0001.pdf")
    )
}
