package ru.traksos.minidiagnostic

internal object MiniUdsRenault {
    // MiniProfileData: 34 Renault Trucks rows with full 18DAF2xx RX, 68_1_500_*,
    // excluding D series. Merge SIM and engine variants without introducing new addresses.
    // Physical TX follows ISO-TP normal fixed addressing, not a recorded Renault reply.
    // https://can-isotp.readthedocs.io/en/latest/isotp/addressing.html
    // T, communication bus architecture, p. 5. C2c is a diagram location, not a pin.
    // https://krutilvertel.com/pdf/demo/motorist/wiring-diagrams-renault-t-series-2013-demo.pdf#page=2
    // T3101458, pp. 418–419: X43. Renault 339003 B-20: diagnostic wires 7018/7019.
    // https://fr.scribd.com/document/461410605/Wiring-diagram-renault-T
    // https://www.scribd.com/document/570064781
    // SAE J1962 §6.3 assigns 6/14 conditionally. Require verification for this chassis.
    // https://jaxengineer.com/wp-content/download/SAE-J1962-2016.pdf
    private fun target(address: String, label: String) = MiniUdsTarget(address, label, "F2")

    val groups: List<MiniUdsGroup> = listOf(
        MiniUdsGroup(
            key = "RENAULT_T_EURO_VI",
            title = "Renault Trucks T · Euro VI · 18DA",
            connection = "Проверьте по схеме шасси прямой кабель к розетке X43 (OBD-16) и диагностическую CAN " +
                "на 6/14. Сверьте провода 7018 (+) и 7019 (−). Разъём X26 для FMS не подходит. " +
                "Ответы блоков на машине не проверены.",
            targets = listOf(
                target("10", "EECU · двигатель DTi"),
                target("11", "ACM · нейтрализация выхлопа"),
                target("18", "TECU · коробка передач"),
                target("20", "CCIOM · центральный модуль шасси"),
                target("21", "FCIOM · передний модуль шасси"),
                target("22", "RCIOM · задний модуль шасси"),
                target("23", "APM · подготовка воздуха"),
                target("24", "VMCU · центральный блок автомобиля"),
                target("26", "WRG · беспроводное управление"),
                target("28", "EBS · тормоза"),
                target("30", "FAS · рулевое управление передней осью"),
                target("40", "CIOM · модуль кабины"),
                target("41", "TGW · телематика"),
                target("50", "DACU · помощь водителю"),
                target("51", "LPOS · контроль полосы"),
                target("52", "FLS · передний радар"),
                target("53", "SRS · пассивная безопасность"),
                target("60", "HMIIOM · органы управления и индикация"),
                target("61", "IC · панель приборов"),
                target("62", "SID · дополнительный дисплей"),
                target("63", "VS · управление видео"),
                target("80", "AUDIO · аудиосистема"),
                target("98", "CCM · климат кабины"),
                target("A0", "DDM · дверь водителя"),
                target("A1", "PDM · дверь пассажира"),
                target("A2", "LECM · бытовое оборудование кабины"),
                target("C0", "ALARM · охранная сигнализация"),
                target("E6", "BBM · надстройка"),
                target("EE", "TACHO · тахограф")
            )
        )
    )
}
