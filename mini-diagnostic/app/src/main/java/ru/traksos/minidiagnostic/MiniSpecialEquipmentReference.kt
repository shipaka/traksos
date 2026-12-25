package ru.traksos.minidiagnostic

/** Source-backed civil equipment reference only. Document dates are not model years.
 * This catalog deliberately contains no transport route, vehicle selection or TX authorization. */
internal enum class SpecialEquipmentEvidence(val label:String) {
    REFERENCE("Справка · подключение не определено"),
    ENGINE("Только двигатель · требуется подтверждение"),
    SPECIAL("Только двигатель · специальный кабель")
}
internal data class SpecialEquipmentEntry(
    val make:String,val model:String,val scope:String,val details:String,val source:String,
    val evidence:SpecialEquipmentEvidence
)
internal object MiniSpecialEquipmentReference {
    val entries=listOf(
        SpecialEquipmentEntry("JCB","Dieselmax 444 Tier III / DCM3.3","Руководство 320/09402, 11.06.2007; год выпуска машины не установлен","Только двигатель. SAE J1939-13; DM1 и DM2 по OEM. Нужен подтверждённый разъём, скорость и кабель.","https://fr.scribd.com/document/493553571/JCB-444-Tier-III-Electronic-Supplement-issue2",SpecialEquipmentEvidence.ENGINE),
        SpecialEquipmentEntry("JCB","EcoMAX Stage IV / Tier 4 IPU","Руководство IPU 2020, стр. 36","Только двигатель. SAE J1939-13 и 250 кбит/с; отдельные форматы DTC не подтверждены.","https://library.mikesservers.com/P/Power%20Tech/PTJ-60-T4F/JCB%20Tier%204%20IPU%20Installation%20Guide_DT_BM_PT_V8.pdf#page=36",SpecialEquipmentEvidence.ENGINE),
        SpecialEquipmentEntry("JCB","430 TA5-55 Stage V / DCM7.24","320/D9181, стр. 70, 75","Только двигатель. Диагностическая розетка SAE J1939-13, активные и ранее активные ошибки; скорость не установлена.","https://www.scribd.com/document/821046027/Manual-JCBEngine",SpecialEquipmentEvidence.ENGINE),
        SpecialEquipmentEntry("Caterpillar","C4.4 / C6.6 / C7.1 Tier 4 Interim","TPD1726E1, 07.09.2010, стр. 61–62, 199; 324E/L/LN и 329E/L/LN: соответствие двигателя проверять по комплектации","Только двигатель. 250 кбит/с, G=CAN-H, F=CAN-L, A=питание+, B=масса. DM1/DM2. Не truck кабель! Нужен отдельный проверенный CAT/Perkins переходник, напряжение и подтверждение драйвера.","https://acdcmarineinc.com/wp-content/uploads/2021/05/Caterpillar-Tier-4-I-E-E-A-I-Manual-C4.4-to-C-7.1-Industrial-Products-TPD1726E1.pdf#page=62",SpecialEquipmentEvidence.SPECIAL),
        SpecialEquipmentEntry("Perkins","1104D-E44TA / 1106D-E70TA","Production Release 1, 04.12.2012, стр. 45–46, 85–86","Только двигатель. 250 кбит/с, G=CAN-H, F=CAN-L, A=питание+, B=масса. DM1/DM2. Не truck кабель! Нужен отдельный проверенный CAT/Perkins переходник, напряжение и подтверждение драйвера.","https://www.scribd.com/document/241998241/Perkins1104D-E44TA1106D-E70TAElectronicAIGuide-pdf",SpecialEquipmentEvidence.SPECIAL),
        SpecialEquipmentEntry("Perkins","1200F Tier 4 Final / Stage IV","TPD1836 Production Release 3.0, стр. 52, 225–226","Только двигатель. 250 кбит/с, G=CAN-H, F=CAN-L, A=питание+, B=масса. DM1/DM2. Не truck кабель! Нужен отдельный проверенный CAT/Perkins переходник, напряжение и подтверждение драйвера.","https://dmiinternational.com/wp-content/uploads/2020/04/1127234-PERKINS-1200F-Electronic-AI-Manual-TPD1836.pdf#page=52",SpecialEquipmentEvidence.SPECIAL),
        SpecialEquipmentEntry("Hyundai","R220LC-9A / R220NLC-9A","Руководство, гл.10 и 2013, стр. 4-1","Розетка RS232/J1939 для ECM; точный разъём, скорость и проводка для адаптера не установлены.","https://manualshyundai.com/uploads/posts/r220nlc-9a/hyundai-r220nlc-9a-component-location-manual.pdf#page=2",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Hyundai","R235LCR-9 / R145CR-9 / R160LC-9 / R180LC-9","HHIE training, стр. 111–112","Отдельные соединения Cummins и Mitsubishi; назначение контактов и скорость не подтверждены. Нельзя использовать общий переходник без проверки.","https://www.scribd.com/document/799843500/Training-Crawler-Exc-9-a",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Komatsu","PC200-10M0","SEN06867, 2021","J1939 TOOL port указан; полная распиновка и скорость сервисной цепочки не установлены.","https://www.scribd.com/document/697837635/Shop-Manual-PC200-10M0-2021-SEN06867",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Komatsu","PC210LCi-10 / PC200i-10","Технический отчёт Komatsu 2014, стр.5","J1939 подтверждён внутри системы управления, не как обычный диагностический порт.","https://www.komatsu.jp/en/-/media/home/aboutus/innovation/technology/techreport/2014/en/167_e01.pdf#page=5",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Volvo CE","EC360B","Руководство электрооборудования","J1939 управления и отдельная информационная сеть J1708; нельзя переносить грузовой профиль Volvo.","https://www.scribd.com/document/391516051/3-Elec-System-Warning-System-Information-System-Instruments",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Volvo CE","L180E","Руководство, стр.486","Диагностика по информационной сети, J1939 отдельно для управления. Обычная сервисная цепочка J1939 не подтверждена.","https://www.manualslib.com/manual/4252396/Volvo-L180e.html?page=486",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Hitachi","ZX200-5G / ZX210-5G","Руководство 2011; CAN0 и CAN1","CAN двигателя известен, SAE J1939-73 и параметры разъёма неизвестны; не переносить с Isuzu truck.","https://www.scribd.com/document/739839017/Hitachi-ZX200-5G-ZX200LC-5G-ZX210LC-5G-ZX210H-5G-ZX210LCH-5G-ZX210K-5G-ZX210LCK-5G-Service-manual-Operational-Principle-Troubleshooting-Worksho",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("Doosan / Develon","DX225LC-3 / DL06","Брошюра 2012, руководство DL06 2007, стр.153","14-контактный SCAN-200 gateway; стандартный SAE73 через него не доказан. Не переносить на другие поколения Develon.","https://marinedieselbasics.com/wp-content/uploads/edd/Doosan-DL06-Operator.pdf#page=153",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("SDLG","LG6210E / LG6225E","Руководство обслуживания","J1939 на ECU JA 14H/6L. Это не диагностическая розетка! Нужна отдельная схема DLC.","https://www.scribd.com/document/850350289/SDLG-LG6210E-LG6225E-Service-Manual",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("XCMG","XE215C / XE210 series","Руководство XE215C; покрытие Jaltest XE210","J1939 внутренней шины XE215C и чтение Cummins J1939 в каталоге XE210. Точный сервисный DLC, год и скорость не установлены.","https://www.jaltest.com/en/coverage/11/151/11866/ohw-heavy-equipment/xcmg/xe210-series/",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("LiuGong","CLG856III","Руководство, стр.440","9-контактная сервисная розетка XJ6 36B0527 J1939/J1587 для INSITE; скорость и контакты не установлены.","https://www.scribd.com/document/623750107/CLG856III-Wheel-Loader-Service-Manual",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("LiuGong","CLG835H Cummins V","Руководство 13.04.2021, стр.2-137","Таблицы SPN/FMI; варианты двигателя QSB4.5 / QSB6.7 / QSL9 / QSG12 в общей таблице не означают, что все они стоят на этой модели. DLC не подтверждён.","https://www.scribd.com/document/849707653/CLG835H-Cummins-v-Liugong-Wet-Axle-4BP190-Service-Manual-202104000-En",SpecialEquipmentEvidence.REFERENCE),
        SpecialEquipmentEntry("John Deere","PowerTech 4.5 / 6.8 L Level 11","CTM220, 21.01.2004, стр.04-160-10","Сервисная диагностика двигателя через 9-контактный разъём, точные SAE73, скорость, модель шасси и контакты неизвестны. ISOBUS не заменяет J1939.","https://studylib.net/doc/27530352/service-manual-jd4045-ctm220",SpecialEquipmentEvidence.REFERENCE)
    )
    fun search(query:String):List<SpecialEquipmentEntry>{
        val words=query.trim().split(Regex("\\s+")).filter{it.isNotBlank()}
        return entries.filter{row->
            val searchable=listOf(row.make,row.model,row.scope,row.details).joinToString(" ")
            words.all{searchable.contains(it,ignoreCase=true)}
        }
    }
}
