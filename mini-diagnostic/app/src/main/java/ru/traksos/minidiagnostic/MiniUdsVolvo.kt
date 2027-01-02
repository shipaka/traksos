package ru.traksos.minidiagnostic

internal object MiniUdsVolvo {
    // Volvo identification example, 500 kbit/s, tables 1 and 2, §0056.
    // https://patents.google.com/patent/CN111984304B/en
    // https://patentimages.storage.googleapis.com/79/f7/4a/de7224101c2e2c/CN111984304B.pdf#page=8
    // B11 takes 1F4111F2 from §0056 alone. In §0062 both the request and flow control
    // show 1F4011F2 (B11b). Do not retry on that address. No model year or DTC proof.
    // Routes15 B50/B51/B52 have catalogue RX only. Their TX is an explicit hypothesis.
    // X43 wiring example XA, p. 130, not evidence that this chassis supports 1F40.
    // https://xn--90aciajizlf4g2b.xn--p1ai/wp-content/uploads/2020/04/Wiring-Diagram-FH4.pdf#page=130
    private fun target(address: String, label: String) = MiniUdsTarget(address, label, "F2", "1F41")

    val groups: List<MiniUdsGroup> = listOf(
        MiniUdsGroup(
            key = "VOLVO_1F40",
            title = "Volvo · 1F41 / 1F40",
            connection = "Только для блоков с подтверждённой адресацией 1F41 / 1F40. Сверьте по схеме шасси " +
                "прямой кабель и диагностическую CAN на 6/14 разъёма OBD-16. " +
                "В описании ACM есть два варианта адреса запроса. Для 50, 51 и 52 адрес расчётный. " +
                "Чтение ошибок на машине не проверено.",
            targets = listOf(
                target("10", "EMS · двигатель"),
                target("11", "ACM · нейтрализация выхлопа"),
                target("50", "DACU · помощь водителю · TX расчётный"),
                target("51", "LPOS · контроль полосы · TX расчётный"),
                target("52", "FLS · передний датчик обзора · TX расчётный")
            )
        )
    )
}
