package ru.traksos.minidiagnostic

// Reference only. No replacement, programming or diagnostic authorization.
object MiniTransmissionPartExtension {
    val entries=listOf(
        EcuPartReference("Allison",VehicleKind.TRUCK,"29562546","Gen6 C71M",PartRole.ECU,"12 В, шестиступенчатые исполнения; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29562547","Gen6 C72M",PartRole.ECU,"12 В, 6/7 ступеней, ретардер; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29562548","Gen6 C73M",PartRole.ECU,"12/24 В, сервисный TCM Gen6; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29556882","Gen5 A61",PartRole.ECU,"TCM Gen5; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29556883","Gen5 A62",PartRole.ECU,"TCM Gen5; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29556884","Gen5 A63",PartRole.ECU,"Сервисный TCM Gen5; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29558100","Gen5 A6C",PartRole.ECU,"Сервисный TCM семейства A6; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("Allison",VehicleKind.TRUCK,"29551869","Gen4 A59",PartRole.ECU,"Сервисный TCM Gen4; номер незапрограммированного блока по SIL 14-TR-21. Gen5 и Gen6 несовместимы.","https://static.nhtsa.gov/odi/tsbs/2021/MC-10203293-9999.pdf",PartEvidence.OEM),
        EcuPartReference("ZF",VehicleKind.TRUCK,"6070023002","TraXon 12TX",PartRole.ECU,"Номер TCU по поставщику; применимость, ревизия и заявленная взаимозаменяемость не подтверждены.","https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html",PartEvidence.SECONDARY),
        EcuPartReference("ZF",VehicleKind.TRUCK,"0501337233","TraXon 12TX",PartRole.ECU,"Номер TCU по поставщику; применимость, ревизия и заявленная взаимозаменяемость не подтверждены.","https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html",PartEvidence.SECONDARY),
        EcuPartReference("ZF",VehicleKind.TRUCK,"0501331678","TraXon 12TX",PartRole.ECU,"Номер TCU по поставщику; применимость, ревизия и заявленная взаимозаменяемость не подтверждены.","https://www.hnjingfu.com/chassis-parts/zf/ZF-Parts/2508.html",PartEvidence.SECONDARY),
        EcuPartReference("ZF / WABCO",VehicleKind.TRUCK,"6009074027","AS Tronic",PartRole.ASSEMBLY,"Модуль КПП IVECO по ремонтному центру; состав узла и поколение сверить.","https://ecurepair.pt/caixa-velocidades/149-mdulo-caixa-de-velocidades-iveco-wabco-zf-as-tronic.html",PartEvidence.SECONDARY)
    )
}
