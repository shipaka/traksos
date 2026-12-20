package ru.traksos.minidiagnostic

import java.math.BigDecimal

/** Autocom HD Haldex ABS, article 4439. Offline comparison only. */
internal object HaldexTyreScale {
    // At least two populated columns cannot be explained by one N even
    // allowing half a unit of rounding per column. Never infer a replacement.
    private val disputed = listOf(
        "F 20 PILOTE X",
        "F 20 TYPE X",
        "G 20 TYPE X",
        "11.00 R 20",
        "11.00 R 22",
        "12.00 R 20",
        "12.00 R 22",
        "12.00 R 24",
        "13.00 R 20",
        "14.00 R 20",
        "14.75/80 R 20",
        "14/80 R 20",
        "16.5 R 22.5",
        "295/80 R 22.5",
        "305/70 R 22.5"
    )

    private fun key(value: String) = value.uppercase().replace(',', '.').filterNot { it.isWhitespace() }

    fun warning(size: String): String? {
        val name = key(size)
        val match = disputed.firstOrNull { key(it) == name } ?: return null
        val duplicate = if (match == "305/70 R 22.5") " У размера две разные строки." else ""
        return "$match · коэффициенты в таблице 4439 противоречат друг другу.$duplicate Сверьте исходные данные шины."
    }

    fun calculate(revolutions: String, teeth: String): BigDecimal? {
        val n = revolutions.trim().replace(',', '.')
        val t = teeth.trim()
        if (!Regex("[0-9]+([.][0-9]+)?").matches(n) || !Regex("[0-9]+").matches(t)) return null
        val revPerKm = n.toBigDecimalOrNull() ?: return null
        val count = t.toIntOrNull() ?: return null
        if (revPerKm.signum() <= 0 || count <= 0) return null
        return revPerKm.multiply(BigDecimal.valueOf(count.toLong())).movePointLeft(2).stripTrailingZeros()
    }
}
