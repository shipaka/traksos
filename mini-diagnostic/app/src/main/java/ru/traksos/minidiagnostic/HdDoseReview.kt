package ru.traksos.minidiagnostic

import java.math.BigDecimal
import java.math.RoundingMode

/** Autocom serial_help HD dosing articles. Completed measurements only. */
internal object HdDoseReview {
    data class Mode(
        val label: String, val article: String, val minimum: String, val maximum: String = "",
        val seconds: Int = 0, val strict: Boolean = false, val unit: String = "мл"
    ) {
        val reference: String get() = when {
            minimum.isEmpty() -> "Эталон из отчёта, мл"
            maximum.isNotEmpty() -> "$minimum–$maximum $unit"
            strict -> "> $minimum $unit"
            else -> "≥ $minimum $unit"
        }
    }

    val modes = listOf(
        Mode("MAN NONOX · средняя подача", "man_adblue_nonox_dosingtest_4186", "220", "280", 330),
        Mode("MAN NONOX · высокая подача", "man_adblue_nonox_dosingtest_4186", "380", "460", 275),
        Mode("MAN · дозатор, большая подача", "man_adblue_metering_module_test", "150", "190", 90),
        Mode("MAN · дозатор, средняя подача", "man_adblue_metering_module_test", "70", "95", 180),
        Mode("MAN · дозатор, малая подача", "man_adblue_metering_module_test", "35", "55", 300),
        Mode("MAN · максимум подающего модуля", "man_adblue_maximum_supply_module_quantity", "220"),
        Mode("Mercedes · дозирование, не A67", "mb_adblue_dosingtest", "250", strict = true),
        Mode("DAF EAS · 129 мл ±10%", "daf_eas_adblue_circuit_test_inject", "116.1", "141.9"),
        Mode("Renault · 5/7 л, 100 г", "renault_dosing_test", "86", "96"),
        Mode("Renault · 5/7/11 л, 200 г", "renault_dosing_test", "173", "192"),
        Mode("Renault · 13 л, 300 г", "renault_dosing_test", "260", "288"),
        Mode("Volvo · 7 л, 100 г", "volvo_dosing_test", "84", "99"),
        Mode("Volvo · 9/11 л, 200 г", "volvo_dosing_test", "170", "197"),
        Mode("Volvo · 13/16 л, 300 г", "volvo_dosing_test", "260", "290"),
        Mode("Volvo ACM · 60 г, объём", "volvo_acm_dosingtest_3837", "49", "60"),
        Mode("Volvo ACM · 240 г, объём", "volvo_acm_dosingtest_3837", "196", "240"),
        Mode("Volvo ACM · 60 г, масса", "volvo_acm_dosingtest_3837", "54", "66", unit = "г"),
        Mode("Volvo ACM · 240 г, масса", "volvo_acm_dosingtest_3837", "216", "264", unit = "г"),
        Mode("Scania · сравнение с заданием", "scania_adblue_doseringstest", "")
    )

    private fun amount(text: String): BigDecimal? {
        val value = text.trim().replace(',', '.')
        if (value.length > 16 || !Regex("[0-9]+([.][0-9]+)?").matches(value)) return null
        return value.toBigDecimalOrNull()
    }

    private fun BigDecimal.display() = stripTrailingZeros().toPlainString().replace('.', ',')

    fun review(mode: Mode, input: String, target: String = ""): String {
        val value = amount(input) ?: return "Введите неотрицательное число."
        if (mode.minimum.isEmpty()) {
            val nominal = amount(target)?.takeIf { it.signum() > 0 } ?: return "Укажите положительный эталон из отчёта."
            return "Факт − задание · ${(value - nominal).display()} мл. Допуск не задан."
        }
        val low = BigDecimal(mode.minimum)
        val high = mode.maximum.takeIf { it.isNotEmpty() }?.let { BigDecimal(it) }
        val comparison = when {
            value < low -> "Ниже границы на ${(low - value).display()} ${mode.unit}"
            mode.strict && value.compareTo(low) == 0 -> "Равно порогу, требуется строго больше"
            high != null && value > high -> "Выше границы на ${(value - high).display()} ${mode.unit}"
            high == null -> "Минимальное условие выполнено"
            else -> "В указанном диапазоне"
        }
        if (mode.seconds == 0) return comparison
        val rate = value.multiply(BigDecimal("60")).divide(BigDecimal(mode.seconds), 3, RoundingMode.HALF_UP)
        return comparison + "\nСредняя подача за ${mode.seconds} с · ${rate.display()} мл/мин"
    }
}
