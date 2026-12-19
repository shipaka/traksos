package ru.traksos.minidiagnostic

import java.math.BigDecimal

/** Manual offline reference calculations. No wire encoding or write operation. */
internal object OemReferenceMath {
    private val suspect = listOf(
        "F 20 PILOTE X","F 20 TYPE X","G 20 TYPE X","11.00 R 20","11.00 R 22",
        "12.00 R 20","12.00 R 22","12.00 R 24","13.00 R 20","14.00 R 20",
        "14.75/80 R 20","14/80 R 20","16.5 R 22.5","295/80 R 22.5","305/70 R 22.5"
    )
    private val notes = linkedMapOf(
        "haldex" to "Haldex ABS прицепа · 4439\nK = N × T / 100. N — измеренные об/км, T — число зубьев. Только для отсутствующего в таблице размера. Запрос calc=haldex N T.\nВ 15 строках K уменьшается при росте T. Эти строки исключены из подстановки. Список — calc=conflicts.",
        "traxon" to "ZF TraXon · 5448 и 5447\nТочка замыкания — мм × 100. Для бывшего в употреблении сцепления — (A + B) × 100. Запрос calc=traxon мм или calc=traxon A B.",
        "intarder" to "Renault · ZF Intarder · пропорциональный клапан\n0, 50, 100 % соответствуют 0, 212, 425 мА. |Запрос − факт| ≤ 5 мА. Запрос calc=intarder процент факт_мА. Без интерполяции.",
        "ngt" to "Mercedes NGT · 5786 · клапан водяного насоса\n0 % — максимум выхода, 60 % — минимум. Промежуточная характеристика не установлена."
    )
    private fun BigDecimal.show() = stripTrailingZeros().toPlainString()
    private const val warning = "\nСправочно. Не для записи в ЭБУ или расшифровки CAN."

    @JvmStatic fun lookup(words: Array<String>): List<String> {
        val key = words.first().substringAfter('=')
        if (key == "help") return (notes + OemSampleMath.notes).map { (id,text) -> "calc=$id · $text$warning" }
        if (key in OemSampleMath.notes) return listOf(OemSampleMath.calculate(key, words.drop(1)) + warning)
        if (key == "conflicts") return listOf("Haldex ABS · 4439 · противоречия в таблице\n" +
            suspect.joinToString("\n") + "\nСверить размер и число зубьев по независимому источнику." + warning)
        val note = notes[key] ?: return listOf("Доступные расчёты · calc=help")
        fun result(s: String) = listOf(note + s + warning)
        fun invalid() = result("\nНедопустимые аргументы. Проверьте число значений и единицы.")
        if (words.size == 1) return result("")
        val args = words.drop(1).map {
            if (!Regex("[0-9]{1,9}([.,][0-9]{1,6})?").matches(it)) return invalid()
            BigDecimal(it.replace(',','.'))
        }
        val a = args.first()
        return when (key) {
            "haldex" -> {
                if (args.size != 2 || a.signum() == 0 || args[1].signum() == 0 ||
                    args[1].stripTrailingZeros().scale() > 0) return invalid()
                result("\nK без округления · " + (a * args[1]).movePointLeft(2).show())
            }
            "traxon" -> {
                if (args.size !in 1..2) return invalid()
                val code = args.fold(BigDecimal.ZERO, BigDecimal::add).movePointRight(2)
                if (code.stripTrailingZeros().scale() > 0) return result("\nТочность выше сотой мм. Округление не задано.")
                result((if (args.size == 1) "\nТочка замыкания" else "\nСуммарная толщина") +
                    " · " + code.show() + " сотых мм")
            }
            "intarder" -> {
                if (args.size != 2) return invalid()
                val target = when (a.show()) {
                    "0" -> 0
                    "50" -> 212
                    "100" -> 425
                    else -> return result("\nДля этой точки в справке нет тока.")
                }
                val delta = (args[1] - BigDecimal(target)).abs()
                result("\nРазница · " + delta.show() + " мА" +
                    if (delta > BigDecimal(5)) " · выше 5 мА" else " · в пределах 5 мА")
            }
            else -> invalid()
        }
    }
}
