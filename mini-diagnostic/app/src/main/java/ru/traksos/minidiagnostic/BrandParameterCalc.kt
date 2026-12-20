package ru.traksos.minidiagnostic

internal object BrandParameterCalc {
    val examples = linkedMapOf(
        "MR A8 · 2103" to "39 32 0D F5 01",
        "MR A8 · 1D01" to "00 00 FF FF",
        "MR A8 · 1D02" to "D0 07 00 00",
        "MR A8 · 1D03" to "00 00 D0 07",
        "MR A8 · 1D04" to "C2 81 00 00",
        "BS A4 · 1D02" to "0E 00 0E 00",
        "BS A4 · 1D04" to "0E 00 0E 00",
        "GS 89 · 1D01" to "29 00 FF FF",
        "GS 89 · 1D02" to "00 00 29 00",
        "GS 89 · 1D03" to "00 00 00 00",
        "BS A4 · 2103" to "0A 03 0E FF FF",
        "GS 89 · 2103" to "13 31 0D 06 46",
        "Адрес 02 · 2103" to "3B 31 0D 01 90",
        "MR A8 · 2107" to "6A FF FF FF FF",
        "BS A4 · 1D06" to "FF FF FF FF",
        "BS A4 · 1D08" to "FF FF FF FF",
        "BS A4 · 1D0A" to "FF FF FF FF",
        "Адрес 91 · 1D01" to "22 C8 61 00 00 8C",
        "Адрес 91 · 1E04" to "7F",
        "EMS S8 · 18FF8600" to "56 FF FF FF FF FF FF FF",
        "EMS S8 · 18FF8700" to "7D FF FF FF FF FF FF FF",
        "EMS S8 · 0CFF8100" to "A1 20 FF FF FF FF FF FF"
    )
    private fun flag(n: Int) = listOf("нет","да","ошибка сигнала","недоступно")[n and 3]

    fun decode(key: String, raw: String): String {
        val expected = examples[key]?.split(" ")?.size ?: return "Неизвестный профиль"
        val hex = raw.filterNot { it.isWhitespace() }
        if(hex.length != expected*2 || !hex.matches(Regex("[0-9A-Fa-f]+")))
            return "Нужно байтов HEX — $expected"
        val b = hex.chunked(2).map { it.toInt(16) }
        fun word(i: Int): String {
            val value=b[i]+256*b[i+1]
            return if(value==65535) "FFFF · без значения" else value.toString()
        }
        if(key.startsWith("Адрес 91 · 1D01"))
            return "Три сырых слова LE · ${word(0)} / ${word(2)} / ${word(4)}. Структура и единицы неизвестны."
        if(key.endsWith(" · 1E04"))return "Байт после эха 62 1E 04 · $hex. Назначение неизвестно."
        if(key.endsWith(" · 2107"))return "Байт 1 · ${b[0]} (сырой код). Назначение неизвестно."
        if(key.endsWith(" · 2103") && !key.startsWith("MR "))return "Идентификация · 5 байт. Назначение полей не подтверждено."
        return when(key.substringAfter(" · ")) {
            "2103" -> "Байты 4–5 · U16 LE = ${word(3)}. В журнале MR число 501 совпало с моделью. Гипотеза."
            "18FF8600" -> {
                val n=b[0] and 15
                val injection=when(b[0] ushr 4) {
                    1 -> "Bosch PDE"
                    2 -> "HPI"
                    4 -> "Bosch Common Rail"
                    5 -> "XPI"
                    else -> "не определена"
                }
                "Цилиндры · ${if(n==15) "нет данных" else n.toString()}\nСистема впрыска · $injection\nБайт 1 · младшие и старшие 4 бита"
            }
            "18FF8700" -> (when(b[0]) {
                254 -> "Ошибка сигнала"
                255 -> "Нет данных"
                in 0..250 -> "Уровень AdBlue · ${b[0]*4/10}.${b[0]*4%10}%\nБайт 1 × 0,4%"
                else -> "Вне диапазона 0…250"
            } + "\n" + EngineUnits.dln7(b)).trimEnd()
            "0CFF8100" -> {
                if(b[0]!=161) return "Не подтверждена версия DLN2 A1"
                val state=(b[1] ushr 2) and 15
                val dpf=listOf("активация не нужна","ручная запрещена","подготовка ручной","ручная активна","ручная завершена","ручная прервана","автоматическая запрещена","подготовка автоматической","автоматическая активна","автоматическая завершена","автоматическая прервана").getOrNull(state) ?: "не определено"
                "Регенерация DPF · $dpf\nНизкое давление масла · ${flag(b[2] ushr 4)}\nВысокая температура ОЖ · ${flag(b[3])}\nПорог остановки двигателя превышен · ${flag(b[3] ushr 4)}\nГенератор · ${listOf("нет зарядки","зарядка","резерв","нет данных")[b[4] and 3]}\nФлаги предупреждения, без значений в барах и градусах."
            }
            else -> "Коды U16 LE · ${word(0)} / ${word(2)}\nМладший байт + 256 × старший. Масштаб и единицы не установлены."
        }
    }
}
