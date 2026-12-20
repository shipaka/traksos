package ru.traksos.minidiagnostic

// IVECO-only selector and exact generation-scoped reference candidates.
// Historic range, regional variants and fuel types must not imply ECU compatibility.
internal object IvecoWorkshopR1 {
    // Overlapping model years require manual selection. Never infer a route from a label.
    private val daily = listOf("Daily (2016–2019)", "Daily (2019–2021)", "Daily (2021–2024)", "Daily (2024+)")
    private val dailySystems = daily.flatMapIndexed { i, model ->
        val page = listOf(7385,12875,16714,21330)[i]
        fun ref(key:String, system:TruckSystem, name:String) = TruckFamilyReference(
            "iveco-r1-daily-$page-$key", "IVECO", setOf(model), system, name, TruckReferenceType.CONTROL_UNIT_NAME,
            "Вариант $model по каталогу Jaltest. Сверить по VIN и номеру блока. Канал Autocom не подтверждён.",
            "https://www.jaltest.com/en/coverage/4/29/$page/lcv/iveco-diagnostics/daily/")
        buildList {
            add(ref("engine",TruckSystem.ENGINE,listOf("EDC 17 + SCR","EDC 17","EDC MD1","EDC MD1")[i]))
            add(ref("brakes",TruckSystem.BRAKES,"ABS9/ASR9/ESP9"))
            add(ref("body",TruckSystem.BODY,"BCM"))
            add(ref("gear",TruckSystem.TRANSMISSION,"ZF 8HP Hi-Matic"))
            add(ref("dash",TruckSystem.INSTRUMENTS,listOf("IPC","IC","IC","IC (TFT)")[i]))
            if(i==0) add(ref("ecas",TruckSystem.SUSPENSION,"ECAS 4x2 S2000"))
            if(i>=1) add(ref("gateway",TruckSystem.VEHICLE_CONTROL,"SGW"))
            if(i==1) add(ref("dcu",TruckSystem.AFTERTREATMENT,"DCU"))
            if(i in 1..2) add(ref("asm-wabco",TruckSystem.SUSPENSION,"ASM Wabco (K-line)"))
            if(i>=2) {
                add(ref("airpro",TruckSystem.SUSPENSION,"ASM AMK AirPro"))
                add(ref("cdc",TruckSystem.SUSPENSION,"CDC"))
            }
            if(i==2) add(ref("icc",TruckSystem.INSTRUMENTS,"ICC"))
        }
    }
    val choices = listOf(
        "TurboStar",
        "TurboTech",
        "Eurocargo I",
        "Eurocargo ML Tector",
        "Eurocargo Tector (EDC7 SW 3.3_1)",
        "Eurocargo Euro 4/5",
        "Eurocargo Euro 6 (2013–2021)",
        "Eurocargo Euro 6-E (2022–2024)",
        "Eurocargo Euro 6-E (2024+)",
        "Eurocargo CNG Euro 4/5",
        "Eurocargo CNG Euro 6",
        "EuroStar LD",
        "EuroStar LD Cursor",
        "EuroTech MT/MP",
        "EuroTech MP/MH Cursor",
        "EuroTrakker MP",
        "EuroTrakker MP Cursor",
        "EuroFire",
        "EuroMover",
        "Stralis Multiplex 2008 (MS6.2 P142v63)",
        "Stralis AS Euro 3",
        "Stralis AS Euro 4/5",
        "Stralis AT/AD Euro 3",
        "Stralis AT/AD Euro 4/5",
        "Stralis Hi-Way",
        "Stralis Hi-Road",
        "Stralis Hi-Street",
        "Stralis XP",
        "Stralis NP",
        "Stralis X-Way",
        "Trakker Euro 2/3",
        "Trakker Euro 4/5",
        "Trakker Euro 6",
        "S-Way (2019–2025)",
        "S-Way (2024+)",
        "S-Way NP",
        "X-Way (2019–2023)",
        "X-Way (2024+)",
        "X-Way NP",
        "T-Way (2020–2024)",
        "T-Way (2024+)",
        "Daily 4x4",
        "EcoDaily",
        "eDaily"
    ) + daily
    val entries = dailySystems + listOf(
        TruckFamilyReference("iveco-r1-eurostar-1", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.ENGINE, "EDC MS6.2", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-2", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "ABS C3", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-3", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "ABS D/E", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-4", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "ABS E", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-5", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "EBS", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-6", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.TRANSMISSION, "Eurotronic 2", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-7", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "EST-32", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-8", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BRAKES, "Intarder CAN", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurostar-9", "IVECO", setOf("EuroStar LD Cursor"), TruckSystem.BODY, "Immobiliser", TruckReferenceType.CONTROL_UNIT_NAME, "EuroStar LD Cursor; сверить номер блока и исполнение автомобиля. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/"),
        TruckFamilyReference("iveco-r1-eurotrakker-1", "IVECO", setOf("EuroTrakker MP Cursor"), TruckSystem.ENGINE, "EDC MS6.2", TruckReferenceType.CONTROL_UNIT_NAME, "EuroTrakker MP Cursor; вариант системы по стороннему каталогу. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/987/truck/iveco/eurotrakker-mp-cursor/"),
        TruckFamilyReference("iveco-r1-eurotrakker-2", "IVECO", setOf("EuroTrakker MP Cursor"), TruckSystem.BRAKES, "EBS", TruckReferenceType.CONTROL_UNIT_NAME, "EuroTrakker MP Cursor; вариант системы по стороннему каталогу. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/987/truck/iveco/eurotrakker-mp-cursor/"),
        TruckFamilyReference("iveco-r1-eurotrakker-3", "IVECO", setOf("EuroTrakker MP Cursor"), TruckSystem.TRANSMISSION, "Ecomat 2", TruckReferenceType.CONTROL_UNIT_NAME, "EuroTrakker MP Cursor; вариант системы по стороннему каталогу. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/987/truck/iveco/eurotrakker-mp-cursor/"),
        TruckFamilyReference("iveco-r1-eurotrakker-4", "IVECO", setOf("EuroTrakker MP Cursor"), TruckSystem.TRANSMISSION, "Eurotronic 2", TruckReferenceType.CONTROL_UNIT_NAME, "EuroTrakker MP Cursor; вариант системы по стороннему каталогу. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/987/truck/iveco/eurotrakker-mp-cursor/"),
        TruckFamilyReference("iveco-r1-eurocargo-1", "IVECO", setOf("Eurocargo Euro 6 (2013–2021)"), TruckSystem.ENGINE, "EDC 17 CV41", TruckReferenceType.CONTROL_UNIT_NAME, "Eurocargo Euro 6, 2013–2021; не CNG и не более поздний Euro 6-E без сверки. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/5038/truck/iveco/eurocargo-euro-6/"),
        TruckFamilyReference("iveco-r1-eurocargo-2", "IVECO", setOf("Eurocargo Euro 6 (2013–2021)"), TruckSystem.AFTERTREATMENT, "Denox 2.2", TruckReferenceType.CONTROL_UNIT_NAME, "Eurocargo Euro 6, 2013–2021; не CNG и не более поздний Euro 6-E без сверки. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/5038/truck/iveco/eurocargo-euro-6/"),
        TruckFamilyReference("iveco-r1-sway-1", "IVECO", setOf("S-Way (2019–2025)"), TruckSystem.ENGINE, "EDC MD1", TruckReferenceType.CONTROL_UNIT_NAME, "S-Way 2019–2025; границы стороннего каталога перекрываются с 2024+, сверить VIN и ECU. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/"),
        TruckFamilyReference("iveco-r1-sway-2", "IVECO", setOf("S-Way (2019–2025)"), TruckSystem.AFTERTREATMENT, "Denox 6-HD", TruckReferenceType.CONTROL_UNIT_NAME, "S-Way 2019–2025; границы стороннего каталога перекрываются с 2024+, сверить VIN и ECU. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/"),
        TruckFamilyReference("iveco-r1-sway-3", "IVECO", setOf("S-Way (2019–2025)"), TruckSystem.VEHICLE_CONTROL, "SGW", TruckReferenceType.CONTROL_UNIT_NAME, "S-Way 2019–2025; границы стороннего каталога перекрываются с 2024+, сверить VIN и ECU. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/"),
        TruckFamilyReference("iveco-r1-sway-4", "IVECO", setOf("S-Way (2019–2025)"), TruckSystem.TRANSMISSION, "Hi-TroniX (TraXon)", TruckReferenceType.CONTROL_UNIT_NAME, "S-Way 2019–2025; границы стороннего каталога перекрываются с 2024+, сверить VIN и ECU. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/"),
        TruckFamilyReference("iveco-r1-sway-5", "IVECO", setOf("S-Way (2019–2025)"), TruckSystem.VEHICLE_CONTROL, "E-HORIZON", TruckReferenceType.CONTROL_UNIT_NAME, "S-Way 2019–2025; границы стороннего каталога перекрываются с 2024+, сверить VIN и ECU. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/"),
        TruckFamilyReference("iveco-r1-xway-1", "IVECO", setOf("X-Way (2024+)"), TruckSystem.ENGINE, "EDC MD1", TruckReferenceType.CONTROL_UNIT_NAME, "X-Way 2024+; конкретная комплектация не установлена. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/"),
        TruckFamilyReference("iveco-r1-xway-2", "IVECO", setOf("X-Way (2024+)"), TruckSystem.AFTERTREATMENT, "Denox 6-HD", TruckReferenceType.CONTROL_UNIT_NAME, "X-Way 2024+; конкретная комплектация не установлена. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/"),
        TruckFamilyReference("iveco-r1-xway-3", "IVECO", setOf("X-Way (2024+)"), TruckSystem.VEHICLE_CONTROL, "SGW", TruckReferenceType.CONTROL_UNIT_NAME, "X-Way 2024+; конкретная комплектация не установлена. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/"),
        TruckFamilyReference("iveco-r1-xway-4", "IVECO", setOf("X-Way (2024+)"), TruckSystem.TRANSMISSION, "Allison 3000/4000 (5th Gen)", TruckReferenceType.CONTROL_UNIT_NAME, "X-Way 2024+; конкретная комплектация не установлена. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/"),
        TruckFamilyReference("iveco-r1-xway-5", "IVECO", setOf("X-Way (2024+)"), TruckSystem.TRANSMISSION, "Hi-TroniX (TraXon)", TruckReferenceType.CONTROL_UNIT_NAME, "X-Way 2024+; конкретная комплектация не установлена. Это справочный вариант, не подтверждение связи или распиновки.", "https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/")
    )
}
