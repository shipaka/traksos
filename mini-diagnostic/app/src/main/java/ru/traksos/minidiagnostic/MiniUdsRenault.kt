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

    // One separate record, 9hdrenault_acm_dseries_1 SIM 1 (18DAF211, 68_1_500_*).
    // X43 / A174, D Narrow 337004/09 and /15, D Wide 337003/13. The HB1
    // connector index is not a pinout. Require the ISO 15765-4 installation
    // per J1962 6.3.5/8. D has no evidence here for the other T addresses.
    // https://www.scribd.com/document/522496732/D-Narrow
    // https://www.scribd.com/document/889475091/RENAULT-TRUCKS-D-2019
    // https://fr.scribd.com/document/1032921158/C-D-WIDE-337003-V13-renault-trucks
    // https://jaxengineer.com/wp-content/download/SAE-J1962-2016.pdf#page=14
    const val D_ACM="RENAULT_D_ACM"
    // 8hdrenault_dti8_1, 18DAF210, 68_1_500_*. 337004/09 pp.227–230,
    // 337004/15 and 337003/13 pp.223–226 show A14 on the 8-litre variant.
    // The reverse address is derived. Do not transfer the T inventory or the
    // D-series-only aftertreatment profile to a C with the same engine.
    const val DTI8="RENAULT_DTI8_A14"
    val groups: List<MiniUdsGroup> = listOf(
        MiniUdsGroup(D_ACM,"Renault Trucks D / D Wide · блок очистки выхлопа",
            "Только дизель Евро VI и блок A174. D со стандартной кабиной и DTi 5/8 по схемам 337004/09 (2017) или 337004/15 (2019). "+
            "D Wide с DTi 8 по схеме 337003/13 (2018). Для D18 только 18 т с DTi 8, для 320 только D Wide DTi 8. "+
            "Нужна подтверждённая по схеме шасси X43 с ISO 15765-4 на 6/14, 500 кбит/с. "+
            "Только прямой кабель. Колодки X26, X53 и X943 не подходят. Прочие блоки не опрашиваем.",
            listOf(target("11","ACM A174 · нейтрализация выхлопа"))),
        MiniUdsGroup(
            key=DTI8,
            title="Renault Trucks D / D Wide / C · DTi 8 · двигатель A14",
            connection="Только дизель DTi 8 Евро VI с A14. D Narrow 250/280 по 337004/09 (2017) или 337004/15 (2019). "+
                "D Wide или C с кабиной 2,3 м по 337003/13 (2018). Для D18 сверить 18 т, для индекса 320 только D Wide. "+
                "Нужны подтверждённые X43 и диагностическая CAN на 6/14, 500 кбит/с, прямой кабель. "+
                "Исключены DTi 5/11/13, газ, Premium, Midlum, FMS и DoIP. Опрос только двигателя.",
            targets=listOf(target("10","EECU A14 · DTi 8"))
        ),
        MiniUdsGroup(
            key = "RENAULT_T_EURO_VI",
            title = "Renault Trucks T · Euro VI · 18DA",
            connection = "Только T или T High Евро VI с двигателем DTi. Для T430 нужен DTi 11, для T440 и T520 — DTi 13. "+
                "Проверьте по схеме шасси прямой кабель к розетке X43 (OBD-16) и диагностическую CAN " +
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
