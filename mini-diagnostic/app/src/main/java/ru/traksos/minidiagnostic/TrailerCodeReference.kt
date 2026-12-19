package ru.traksos.minidiagnostic

import java.util.Locale

/** Offline display codes only. No DTC transport, configuration or pin selection.
 * serial_help: hd_knorr_a18_faultcodes, hd_knorr_kb3ta_faultcodes,
 * hd_haldex_modal_faultcodes, hd_tr_read_from_ecu_knorr_g2_v3_0_5713.
 */
internal object TrailerCodeReference {
    private val cn = listOf(
        "G2/G2.1 Standard" to setOf(24,504),
        "G2/G2.1 Premium" to setOf(30,300,400,500),
        "G2.2 Standard" to setOf(900,1000,1001,1003,1010,1011,1013,1020,1021,1023,1030,1031,1033,1040,1041,1043,1050,1051,1053,1060,1061,1063,1070,1071,1073,1080,1081,1083,1090,1091,1093),
        "G2.2 Standard Plus" to setOf(1100,1101,1110,1111,1120,1121,1130,1131,1150,1151,1160,1161,1170,1171,1180,1181,1190,1191),
        "G2.2 Premium" to setOf(2000,2010,2020,2030,2101,2111,2121,2131,2141,2151,2161,2171,2181,2201,2211,2221,2231,2241,2251,2261,2271,2281,7001,7011)
    )
    private val parts = listOf(
        "ES2060 · G2.0 Premium · 2S/2M–6S/3M" to setOf("K019300","K019302","K019309"),
        "ES2060 · G2.0 Standard · 2S/2M" to setOf("K019340","K019342","K019349"),
        "ES2060 · G2.1 Premium · 2S/2M–6S/3M" to setOf("K019310","K019312","K019319"),
        "ES2060 · G2.1 Standard · 2S/2M" to setOf("K019350","K019352","K019359"),
        "ES2090 · G2.2 Standard · 2S/2M" to setOf("K055342","K055352","K055359","K055362","K055369"),
        "ES2090 · G2.2 Standard Plus · 2S/2M" to setOf("K055332","K055372","K055379"),
        "ES2095 · G2.2 Premium · 2S/2M–6S/3M" to setOf("K110612","K110619"),
        "ES2070 · TEPM-S" to setOf("K021940"),
        "ES2071 · TEPM-P" to setOf("K027900"),
        "ES2099 · TEPM-A" to setOf("K027940")
    )
    private val a18 = mapOf(1 to "АБС в норме по индикации",2 to "Датчик скорости DFA",
        3 to "Датчик скорости DFB",8 to "Клапан MVA",9 to "Клапан MVB",
        11 to "Масса клапанов GVR или блока GNDL",12 to "Питание",13 to "Универсальный выход",
        14 to "Внутренняя ошибка блока")
    private val layout = mapOf(2 to "2S/2M",3 to "4S/4M",5 to "4S/3M")
    private val red = mapOf(2 to "Левый датчик 1",3 to "Левый датчик 2",4 to "Правый датчик 1",
        5 to "Правый датчик 2",6 to "Левый датчик моста",7 to "Правый датчик моста",
        8 to "Левый модулятор",9 to "Правый модулятор",10 to "Модулятор моста",
        11 to "Питание",12 to "Тормоз автопоезда",15 to "Внутренняя системная ошибка")
    private val yellow = mapOf(2 to "обрыв",3 to "короткое замыкание",4 to "замыкание на плюс АКБ",
        5 to "динамическая ошибка датчика")
    private val supply = mapOf(2 to "низкое напряжение",3 to "высокое напряжение",4 to "обрыв массы")
    private val events = mapOf(
        "00" to "Статус · движение, система сообщает норму",
        "07" to "Статус · стоянка, система сообщает норму",
        "08" to "Замедлитель · обрыв цепи","09" to "Замедлитель · замыкание",
        "0A" to "Привод сброса · обрыв цепи","0C" to "Привод сброса · обрыв цепи",
        "0E" to "Цепь аварийного индикатора","20" to "Наружный зубчатый венец",
        "37" to "Статус · последовательность индикации","40" to "Проводка датчика пересекает ось",
        "80" to "Цепь или изоляция соленоида","90" to "Питание ниже 18 В при работе соленоида",
        "91" to "Цепь питания ISO 7638 или предохранитель","92" to "Питание выше 32 В",
        "93" to "Внутренняя ошибка ЭБУ","99" to "Внутренняя ошибка ЭБУ",
        "A1" to "Функция подъёма · служебная индикация","A2" to "Доступен замедлитель",
        "A3" to "Доступен сигнал блокировки моста","CA" to "Служебное обозначение удаления ошибок",
        "CC" to "Служебное обозначение удаления конфигурации","CF" to "Нет соединения датчика и соленоида")
    private fun modal(code:String):String? {
        events[code]?.let { return it }
        if (code.length != 2) return null
        val group = code[0].digitToIntOrNull() ?: return null
        val n = code[1].digitToIntOrNull() ?: return null
        if (group in 0..2 && n in 1..6) {
            val sensor = ((n+1)/2).toString() + if (n%2==1) "A" else "B"
            val symptom = listOf("обрыв цепи","слабый сигнал","периодически слабый сигнал")[group]
            return "Датчик $sensor · $symptom"
        }
        val channel = when(n) { 1,7 -> "красный"; 2,8 -> "синий"; 3,9 -> "жёлтый"; else -> return null }
        if (group==4 && n<=3) return "Медленный сброс · $channel канал"
        val error = when(group) { 6 -> "обрыв"; 7 -> "замыкание"; 8 -> "замыкание на плюс"; else -> return null }
        val valve = if (n<=3) "удержание" else "разгрузка"
        return "Модулятор · $channel канал · $valve · $error"
    }
    private val examples = listOf("K019300 · Knorr, базовый номер детали", "A18 2 3 · Knorr, первая и вторая группы вспышек",
        "KB3TA 2 4 3 · Knorr, зелёные, красные и жёлтые вспышки",
        "MODAL 01 · Haldex, два символа дисплея с ведущим нулём",
        "CN-1100 · Knorr TEBS, число совместимости из диагностики")
    fun search(query:String):List<String> {
        if (query.isBlank()) return examples
        val words = query.trim().uppercase(Locale.ROOT).split(Regex("\\s+"))
        val key = words.first()
        val values = words.drop(1)
        val label = words.joinToString(" ")
        fun row(value:String?) = listOf("$label · " + (value ?: "Нет расшифровки для этого блока"))
        if (words.size==1 && Regex("K[0-9]{6}(V[0-9]{1,2})?").matches(key)) {
            val model = parts.singleOrNull { key.take(7) in it.second }?.first ?: return row(null)
            if (key.length>7 && "TEPM" in model) return row(null)
            return row("Knorr · $model · таблица 5713. По базовому номеру. Версия и число CN требуют отдельного подтверждения.")
        }
        if (key=="MODAL" && values.size==1) return row(modal(values.first()))
        if (words.size==1 && Regex("CN-[1-9][0-9]{1,3}").matches(key)) {
            val number = key.drop(3).toInt()
            val family = cn.singleOrNull { number in it.second }?.first ?: return row(null)
            val note = when(number) {
                1093 -> "Артикул повреждён в исходной таблице."
                1101 -> "Маска артикула неполная."
                else -> "Артикул и применимость уточняются отдельно."
            }
            return row("Knorr TEBS $family · справка 5713. $note")
        }
        if (values.all { Regex("[1-9][0-9]?").matches(it) }) {
            val counts = values.map { it.toInt() }
            if (key=="A18" && counts.size==2)
                return row(if(counts[0]==2) a18[counts[1]]?.let { "2S/2M · $it" } else null)
            if (key=="KB3TA" && counts.size==3) {
                val (green,r,y) = counts
                val config = layout[green] ?: return row(null)
                val part = red[r] ?: return row(null)
                val type = when {
                    r==11 -> supply[y]
                    r==15 || (y==5 && r !in 2..7) -> null
                    else -> yellow[y]
                }
                return row("$config · $part · " + (type ?: "тип не определён"))
            }
        }
        return examples.filter { it.startsWith(key) }.ifEmpty { examples }
    }
}
