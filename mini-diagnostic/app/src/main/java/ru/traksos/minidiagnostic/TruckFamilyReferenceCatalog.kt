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
            "PACCAR MX",TruckReferenceType.POWERTRAIN_FAMILY,"Семейство двигателей нового поколения XF/XG/XG+; не артикул ECU.",DAF),
        TruckFamilyReference("kamaz-k5-910","КамАЗ",setOf("К5"),TruckSystem.ENGINE,
            "КАМАЗ-910",TruckReferenceType.POWERTRAIN_FAMILY,"Пример КАМАЗ-54901 (2025); точный ЭБУ зависит от исполнения.","https://k5.kamaz.ru/testing"),
        TruckFamilyReference("maz-5440-yamz53603","МАЗ",setOf("5440"),TruckSystem.ENGINE,
            "ЯМЗ-53603.10",TruckReferenceType.POWERTRAIN_FAMILY,"Пример 5440С5, данные дилера; не все 5440.","https://mazsibir.ru/gruzovaya_tekhnika/tyagachi/maz5440"),
        TruckFamilyReference("maz-5440-fast","МАЗ",setOf("5440"),TruckSystem.TRANSMISSION,
            "Fast Gear",TruckReferenceType.POWERTRAIN_FAMILY,"Комплектации по данным дилера; электронное управление и тип коробки требуют проверки.","https://yug.maz-rus.com/catalog/products/maz-5440/"),
        TruckFamilyReference("iveco-sway-cursor13","IVECO",setOf("S-Way"),TruckSystem.ENGINE,
            "Cursor 13",TruckReferenceType.POWERTRAIN_FAMILY,"Дизельная комплектация S-Way, публикация производителя 2023 года.","https://www.iveco.com/africa-mideast-en/discover-iveco/press-room/Press-Releases-en/2023/IVECO-delivers-two-IVECO-S-Way-to-Scuderia-Ferrari"),
        TruckFamilyReference("iveco-sway-hitronix","IVECO",setOf("S-Way"),TruckSystem.TRANSMISSION,
            "HI-TRONIX 12",TruckReferenceType.POWERTRAIN_FAMILY,"Пример S-Way 2023 года; номер контроллера не указан.","https://www.iveco.com/africa-mideast-en/discover-iveco/press-room/Press-Releases-en/2023/IVECO-delivers-two-IVECO-S-Way-to-Scuderia-Ferrari"),
        TruckFamilyReference("iveco-tway-cursor13","IVECO",setOf("T-Way"),TruckSystem.ENGINE,
            "Cursor 13",TruckReferenceType.POWERTRAIN_FAMILY,"Пример T-Way 2021 года; не все комплектации.","https://www.iveco.com/poland/Odkryj-IVECO/centrum-prasowe/Informacja-prasowa/2021/IVECO-Poland-przekazalo-firmie-South-Stream-pierwszy-w-Polsce-nowy-pojazd-IVECO-T-WAY"),
        TruckFamilyReference("iveco-tway-hitronix","IVECO",setOf("T-Way"),TruckSystem.TRANSMISSION,
            "HI-TRONIX 16",TruckReferenceType.POWERTRAIN_FAMILY,"Вариант T-Way из публикации 2021 года; точный ЭБУ не установлен.","https://www.iveco.com/africa-mideast-en/discover-iveco/press-room/Press-Releases-en/2021/IVECO-renews-heavy-line-with-new-IVECO-T-WAY-off-road-and-IVECO-S-WAY-long-haul-truck"),
        TruckFamilyReference("sitrak-c7h-mc13","SITRAK",setOf("C7H"),TruckSystem.ENGINE,
            "MC13.54-50",TruckReferenceType.POWERTRAIN_FAMILY,"Комплектация на сайте российского представительства SINOTRUK; не все C7H.","https://sitrak.ru/tech/sitrak/c7h/"),
        TruckFamilyReference("howo-tx-mc11","HOWO",setOf("TX"),TruckSystem.ENGINE,
            "MC11.40-50",TruckReferenceType.POWERTRAIN_FAMILY,"Пример тягача TX из каталога дилера; не все двигатели TX.","https://nsb.gkgross.ru/brands/howo/"),
        TruckFamilyReference("faw-j6-ca6dm2","FAW",setOf("J6"),TruckSystem.ENGINE,
            "CA6DM2-46E51",TruckReferenceType.POWERTRAIN_FAMILY,"J6P CA4250 6×4, 11 л, конкретная экспортная комплектация.","https://www.faw.com/fawen/ppycp7968/467313/467307/627756/index.html"),
        TruckFamilyReference("faw-j6-ca6dm3","FAW",setOf("J6"),TruckSystem.ENGINE,
            "CA6DM3-50E5",TruckReferenceType.POWERTRAIN_FAMILY,"J6P CA4250 6×4, 13 л, конкретная экспортная комплектация.","https://www.faw.com/fawen/ppycp7968/467313/467307/627759/index.html"),
        TruckFamilyReference("shacman-x3000-weichai","Shacman",setOf("X3000"),TruckSystem.ENGINE,
            "Weichai / Cummins",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты поставщиков двигателя X3000; конкретный двигатель и ECU не установлены.","https://shacman.com/product/3000-series/x3000/"),
        TruckFamilyReference("shacman-x3000-fast-zf","Shacman",setOf("X3000"),TruckSystem.TRANSMISSION,
            "FAST / ZF",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты поставщиков КПП X3000; наличие контроллера и тип коробки проверить.","https://shacman.com/product/3000-series/x3000/"),
        TruckFamilyReference("faw-j6-ca6dl3","FAW",setOf("J6"),TruckSystem.ENGINE,
            "CA6DL3-37E5",TruckReferenceType.POWERTRAIN_FAMILY,"Экспортный CA4250 6×4, 9 л; конкретный вариант, не идентификация ЭБУ.","https://www.faw.com/fawen/ppycp7968/467313/467307/627746/index.html"),
        TruckFamilyReference("faw-j6-ca12tax160m","FAW",setOf("J6"),TruckSystem.TRANSMISSION,
            "CA12TAX160M",TruckReferenceType.POWERTRAIN_FAMILY,"Экспортный CA4250 6×4, 9 л; наличие отдельного TCU не установлено.","https://www.faw.com/fawen/ppycp7968/467313/467307/627746/index.html"),
        TruckFamilyReference("faw-j6-ca12tax210m","FAW",setOf("J6"),TruckSystem.TRANSMISSION,
            "CA12TAX210M",TruckReferenceType.POWERTRAIN_FAMILY,"Экспортный CA4250 6×2R, 11 л; наличие отдельного TCU не установлено.","https://www.faw.com/fawen/ppycp7968/467313/467307/627753/index.html"),
        TruckFamilyReference("faw-j6-ca12tax230m","FAW",setOf("J6"),TruckSystem.TRANSMISSION,
            "CA12TAX230M",TruckReferenceType.POWERTRAIN_FAMILY,"Экспортный CA4250 6×4, 13 л; наличие отдельного TCU не установлено.","https://www.faw.com/fawen/ppycp7968/467313/467307/627759/index.html"),
        TruckFamilyReference("shacman-f3000-engines","Shacman",setOf("F3000"),TruckSystem.ENGINE,
            "Weichai / Cummins",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты двигателей по спецификации F3000; конкретный ЭБУ зависит от комплектации.","https://www.shacman.com/product/3000-series/f3000/"),
        TruckFamilyReference("shacman-f3000-transmission","Shacman",setOf("F3000"),TruckSystem.TRANSMISSION,
            "FAST MT (10/12)",TruckReferenceType.POWERTRAIN_FAMILY,"Механическая КПП по спецификации; наличие TCU не предполагается.","https://www.shacman.com/product/3000-series/f3000/"),
        TruckFamilyReference("shacman-x5000-engines","Shacman",setOf("X5000"),TruckSystem.ENGINE,
            "Weichai / Cummins",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты двигателей по спецификации X5000; конкретный ЭБУ зависит от комплектации.","https://www.shacman.com/product/5000-series/x5000/"),
        TruckFamilyReference("shacman-x5000-transmission","Shacman",setOf("X5000"),TruckSystem.TRANSMISSION,
            "FAST / Eaton / ZF",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты механических и автоматизированных КПП; конкретный контроллер не установлен.","https://www.shacman.com/product/5000-series/x5000/"),
        TruckFamilyReference("shacman-x6000-engines","Shacman",setOf("X6000"),TruckSystem.ENGINE,
            "Weichai / Cummins",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты двигателей по спецификации X6000; конкретный ЭБУ зависит от комплектации.","https://www.shacman.com/product/6000-series/x6000/"),
        TruckFamilyReference("shacman-x6000-transmission","Shacman",setOf("X6000"),TruckSystem.TRANSMISSION,
            "FAST / Eaton / ZF",TruckReferenceType.POWERTRAIN_FAMILY,"Варианты механических и автоматизированных КПП; конкретный контроллер не установлен.","https://www.shacman.com/product/6000-series/x6000/")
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
