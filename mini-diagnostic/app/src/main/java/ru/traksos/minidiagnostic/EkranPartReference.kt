package ru.traksos.minidiagnostic

// Manufacturer catalogue copy, printed identifiers only. No live profile.
object EkranPartReference {
    const val SOURCE="https://b24truck.ru/files/catalog/%D0%90%D0%B2%D1%82%D0%BE%D0%BA%D0%BE%D0%BC%D0%BF%D0%BE%D0%BD%D0%B5%D0%BD%D1%82%D1%8B/ekran.pdf"
    val entries=listOf(
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.014","ЭБК-ДМ",PartRole.ECU,"ММЗ Евро-1/2",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.014-01","ЭБК-ДМ",PartRole.ECU,"ЯМЗ Евро-1/2",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.014-02","ЭБК-ДМ",PartRole.ECU,"КАМАЗ Евро-1/2",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.014-03","ЭБК-ДМ",PartRole.ECU,"Евро-3/4; связь с двигателем по CAN",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016","ЭБК",PartRole.ECU,"КАМАЗ и МАЗ",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-01","ЭБК",PartRole.ECU,"Урал, пневмогидравлический привод",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-02","ЭБК",PartRole.ECU,"МЗКТ, тяжёлые тягачи",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-03","ЭБК",PartRole.ECU,"МАЗ категории N2",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-04","ЭБК",PartRole.ECU,"Евро-3/4, ABS/ASR; связь с двигателем по CAN",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-05","ЭБК",PartRole.ECU,"ABS/ASR с ЭРТС; связь с двигателем по CAN",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRUCK,"АДЮИ.453633.016-09","ЭБК",PartRole.ECU,"Урал, пневматический привод; связь с двигателем по CAN",SOURCE+"#page=14",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRAILER,"АДЮИ.453633.005","ЭБП",PartRole.ECU,"2S/1M, 2S/2M, 4S/2M, 4S/3M",SOURCE+"#page=17",PartEvidence.OEM),
        EcuPartReference("Экран",VehicleKind.TRAILER,"АДЮИ.453633.024","ЭБП-В",PartRole.ECU,"2S/1M, 2S/2M, 4S/2M, 4S/3M, дополнительно 4S/4M",SOURCE+"#page=17",PartEvidence.OEM)
    )
    fun notes(row:EcuPartReference):List<String>{
        if(row.maker!="Экран"||row !in entries)return emptyList()
        return if(row.vehicle==VehicleKind.TRUCK)listOf(
            "Каталог ЭБК: диагностическая память и интерфейс ISO/DIS 9141 описаны для семейства; точный профиль модификации не установлен.",
            "CAN-связь с двигателем в отдельных версиях не доказывает CAN-диагностику. "+SOURCE+"#page=15"
        )else listOf(
            "Каталог ЭБП: память отказов и обмен с диагностическим оборудованием документированы; тип интерфейса в этой записи не уточнён.",
            "Формат электронных DTC и совместимость адаптера не установлены. "+SOURCE+"#page=18"
        )
    }
}
