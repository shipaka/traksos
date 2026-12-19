package ru.traksos.minidiagnostic

import java.math.BigDecimal
import java.math.RoundingMode

/** Recorded measurements from serial_help procedures, never raw CAN or adapter input. */
internal object OemSampleMath {
    val notes = linkedMapOf(
        "elc5" to "Iveco Bus ELC5 · 4473 · левый и правый датчики уровня, В. Каждый 2,46–2,54 В, разница ≤ 0,05 В.",
        "eas" to "DAF EAS · adblue_circuit_test_inject · объём в мл за 400 с. 129 мл ±10 %. Первый замер может быть ниже из-за воздуха.",
        "wheel" to "Renault ABS · wheelspeedsensor · число импульсов за один оборот для варианта 60 ±1.",
        "level" to "Volvo ECS · air suspension / Bus ECS3 levelsensor_test · два сигнала уровня в В. Рабочий интервал 0,5–4,5 В, в режиме езды 2–3 В. Допуск разницы не задан.",
        "gauge" to "Volvo ECS · 4213 · показание ЭБУ и манометра в барах по одному датчику. Допуск не задан.",
        "lpos" to "Volvo LPOS · 4245/4821/4898 · размеры I и J в мм. |I − J| < 100 мм.",
        "axle" to "MAN EBS2/5, EHLA · 3964/3990/3555/3556 · отклонение оси в градусах, 0 ±0,05°.",
        "emd" to "Scania EMD · 5977 · пары задание/факт в барах через пробел за один цикл. Задание 500–1500 бар. Максимум модуля ошибки среди введённых пар.",
        "xpi" to "Scania EMS XPI · 5736 · давления в барах на 0, 2 и 30 с. Первое ≥ 2100 бар. Показаны все интервалы, так как база сравнения для предела 300 бар неоднозначна.",
        "dc12" to "Scania DC12 · compressiontest_dc12 · обороты по шести цилиндрам одного замера. Отклонение от среднего в об/мин. Плюс соответствует меньшей относительной компрессии."
    )
    private val byProfile = listOf(
        "volvo_(?:ecs[23]|air)" to listOf("level","gauge"),
        "volvobus_mid150_ecsgen3" to listOf("level"),
        "volvo_lpos" to listOf("lpos"),
        "man_ebs5|manehla" to listOf("axle"),
        "scaems_emd1" to listOf("emd")
    ).map { (pattern, keys) -> Regex("^[89]hd(?:$pattern)(?:_|$)") to keys }

    @JvmStatic fun references(name: String): List<String> =
        byProfile.firstOrNull { it.first.containsMatchIn(name) }?.second.orEmpty()

    private fun BigDecimal.fmt() = stripTrailingZeros().toPlainString()
    private fun BigDecimal.band(lo:String, hi:String) =
        if (this >= BigDecimal(lo) && this <= BigDecimal(hi)) "в интервале" else "вне интервала"

    fun calculate(key:String, words:List<String>): String {
        val note = "calc=$key · " + notes.getValue(key)
        val invalid = "$note\nПроверьте количество значений, диапазон и единицы."
        if (words.isEmpty()) return note
        val args = words.map {
            if (!Regex("-?[0-9]{1,9}([.,][0-9]{1,6})?").matches(it)) return invalid
            val n = BigDecimal(it.replace(',','.'))
            if (n.signum() < 0 && key != "axle") return invalid
            n
        }
        val count = when (key) {
            "eas","wheel","axle" -> 1
            "xpi" -> 3
            "dc12" -> 6
            "emd" -> if (args.size % 2 == 0) args.size else return invalid
            else -> 2
        }
        if (args.size != count) return invalid
        val a = args.first()
        val diff = a - args.last()
        val delta = diff.abs()
        val body = when (key) {
            "elc5" -> args.mapIndexed { i,n -> "Датчик ${i+1} · ${n.band("2.46","2.54")}" }.joinToString("\n") +
                "\nРазница ${delta.fmt()} В · ${delta.band("0","0.05")}"
            "eas" -> "116,1–141,9 мл · ${a.band("116.1","141.9")} · отклонение ${(a-BigDecimal(129)).fmt()} мл"
            "wheel" -> {
                if (a.stripTrailingZeros().scale() > 0) return invalid
                "59–61 · ${a.band("59","61")}"
            }
            "axle" -> "Модуль ${a.abs().fmt()}° · ${a.abs().band("0","0.05")}"
            "level" -> args.mapIndexed { i,n -> "Датчик ${i+1} · рабочий режим — ${n.band("0.5","4.5")}, езда — ${n.band("2","3")}" }.joinToString("\n") +
                "\nРазница ${delta.fmt()} В"
            "gauge" -> "ЭБУ − манометр · ${diff.fmt()} бар"
            "lpos" -> "Разница ${delta.fmt()} мм · " + if (delta < BigDecimal(100)) "менее 100" else "100 или более"
            "emd" -> {
                val errors = args.chunked(2).map { (target,actual) ->
                    if (target < BigDecimal(500) || target > BigDecimal(1500)) return invalid
                    (target-actual).abs()
                }
                val peak = errors.maxOrNull() ?: return invalid
                "Максимум ${peak.fmt()} бар · пары " + errors.indices.filter { errors[it].compareTo(peak)==0 }.joinToString { (it+1).toString() }
            }
            "xpi" -> {
                val (first,second,last) = args
                fun drop(label:String, value:BigDecimal) = "$label с · ${value.fmt()} бар · " + when {
                    value.signum() < 0 -> "рост"
                    value > BigDecimal(300) -> "падение выше 300"
                    else -> "падение до 300 включительно"
                }
                listOf(if (first < BigDecimal(2100)) "Старт ниже 2100" else "Старт от 2100",
                    drop("0–2",first-second),drop("2–30",second-last),drop("0–30",first-last)).joinToString("\n")
            }
            "dc12" -> {
                if (args.any { it.signum()==0 }) return invalid
                val sum = args.fold(BigDecimal.ZERO,BigDecimal::add)
                val size = BigDecimal(count)
                fun mean(n:BigDecimal) = n.divide(size,3,RoundingMode.HALF_UP).fmt()
                "Среднее ${mean(sum)} об/мин\n" + args.mapIndexed { i,n -> "№${i+1} · ${mean(n*size-sum)}" }.joinToString("\n")
            }
            else -> return invalid
        }
        return "$note\n$body"
    }
}
