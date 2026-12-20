package ru.traksos.minidiagnostic

/** Derived quantities, never additional OEM signals. Both operands belong to one observation. */
internal object HdDerivedFields {
    class Calculation(val pgn: Int, val inputs: List<Int>, val label: String,
                      val formula: String, val unit: String, private val operation: (Double, Double) -> Double?) {
        private val channels = inputs.map { id ->
            MiniJ1939Parameters.signals.single { it.pgn == pgn && it.spn == id }.channel
        }

        fun value(frame: MiniJ1939Observation): Double? {
            if (frame.pgn != pgn) return null
            if (pgn == 65265 && frame.values["cruise_active"] != 1.0) return null
            if (pgn == 65135 && frame.values["acc_target"] != 1.0) return null
            val a = frame.values[channels.first()] ?: return null
            val b = frame.values[channels.last()] ?: return null
            return operation(a,b)?.takeIf { it.isFinite() }
        }
    }

    private fun difference(group: Int, a: Int, b: Int, name: String, unit: String) =
        Calculation(group,listOf(a,b),name,"SPN $a − SPN $b ($unit)",unit) { x,y -> x-y }

    val all = listOf(
        Calculation(65265,listOf(84,595,86),"Отклонение от заданной скорости","SPN 84 − SPN 86 при SPN 595 = 1","км/ч") { x,y -> x-y },
        Calculation(65135,listOf(1586,1798,1588),"Скорость цели минус уставка ACC","SPN 1586 − SPN 1588 при SPN 1798 = 1","км/ч") { x,y -> x-y },
        difference(65163,1390,2980,"Расчётный перепад по входу и выходу клапана","кПа"),
        difference(65271,167,168,"Напряжение зарядки минус напряжение АКБ","В"),
        difference(65274,117,118,"Первичный контур минус вторичный","бар"),
        difference(65264,186,187,"Обороты КОМ относительно задания","об/мин"),
        difference(65113,1721,1722,"Уровень слева минус справа спереди","мм"),
        difference(65113,1724,1723,"Уровень слева минус справа сзади","мм"),
        difference(65112,1725,1726,"Давление слева минус справа спереди","бар"),
        difference(65112,1727,1728,"Давление слева минус справа сзади","бар"),
        difference(65269,170,171,"Температура внутри минус наружная","°C"),
        difference(61444,513,512,"Фактический момент минус запрос водителя без дробной поправки","п.п."),
        difference(65262,175,110,"Температура масла минус температура ОЖ","°C"),
        difference(65271,168,158,"Напряжение АКБ минус напряжение после замка","В"),
        difference(65198,1087,1088,"Давление в контуре 1 минус контур 2","бар"),
        Calculation(61442,listOf(161,191),"Отношение оборотов валов","SPN 161 / SPN 191 при выходных оборотах > 0","") {
            x,y -> if (y > 0) x/y else null
        },
        Calculation(65266,listOf(184),"Мгновенный расход","100 / SPN 184 при экономичности > 0 (л/100 км)","л/100 км") {
            x,_ -> if (x > 0) 100/x else null
        }
    )
}
