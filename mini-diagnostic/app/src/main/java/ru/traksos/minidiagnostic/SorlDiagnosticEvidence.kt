package ru.traksos.minidiagnostic

// Scope is explicitly the documented trailer ABS system, not all SORL units.
// No request bytes, session entry, address, pin mapping or tested compatibility.
object SorlDiagnosticEvidence {
    const val TRAILER_MANUAL="https://sorl.ru/manuals/rukovodstvo-po-ekspluatatsii-abs-sorl.pdf?v0=#page=8"
    const val TOOL_MANUAL="https://sorl.ru/manuals/rukovodstvo-dlya-diagnosticheskogo-oborudovaniya-sorl.pdf#page=2"
    const val TRUCK_CAN_MANUAL="https://sorl.ru/manuals/rukovodstvo-dlya-diagnosticheskogo-oborudovaniya-sorl.pdf#page=6"
    fun notes(targetId:String?):List<String> = if(targetId=="sorl-trailer-abs")listOf(
        "Руководство SORL для ABS прицепа указывает ISO 14230 по K-line.",
        "Заводской тестер 36302900020 документирован для работы с памятью ошибок. Формат электронных DTC, адреса и команды TrakSOS не установлены.",
        "Источник: "+TRAILER_MANUAL
    ) else emptyList()
    fun truckNotes(part:EcuPartReference):List<String>{
        if(part.vehicle!=VehicleKind.TRUCK||part.maker!="SORL")return emptyList()
        return when(part.family){
            "ABS / ASR CM4XL"->listOf("В документации SORL для грузового ABS описан K-line адаптер CM-0505200; конкретный профиль CM4XL не подтверждён.",TOOL_MANUAL)
            "EBS"->listOf("В документации SORL для грузового EBS описано CAN-оборудование 40002206081; конкретный профиль данного блока не подтверждён.",TRUCK_CAN_MANUAL)
            else->emptyList()
        }
    }
}
