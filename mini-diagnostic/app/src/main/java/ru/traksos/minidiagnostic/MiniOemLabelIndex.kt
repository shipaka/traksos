package ru.traksos.minidiagnostic

/** Searchable applicability and field observations. Never instantiate a transport from these rows. */
internal object MiniOemLabelIndex {
    data class Note(val scope: String, val system: String, val identifier: String,
                    val detail: String, val source: String) {
        val number = identifier.takeIf { it.length in 9..10 && it.all(Char::isDigit) }
        val origin get() = when (source) {
            "mpPart" -> "Actros MP3 · USB · номер из ответа"
            "scPart" -> "Scania PGR · журнал · фрагмент поля"
            "man131" -> "MAN T131 · с. 54 и 62–64"
            "nqr35" -> "Isuzu NQR75 · 6E-35"
            "nqr58" -> "Isuzu NQR75 · 6E-58"
            "npr12" -> "Isuzu NPR-HD · диагностика CAN, 2012"
            "isMx" -> "Isuzu México · 4HK1, 2020 · 1A-12"
            "journal" -> "Журнал Mini · Bluetooth"
            "usb" -> "Запись Autocom · USB"
            "w11702" -> "WABCO · ABS, стр. 111–112"
            "w20997" -> "WABCO · ECAS, стр. 199–200"
            "asTrailerLabel" -> "auto-scaner.com · подбор ПО WABCO · сверить"
            "wprem", "wbasic", "wpem" -> "WABCO · TEBS E"
            "halcat" -> "Haldex · EB+ Gen3, стр. 130"
            "kam", "maz", "gaz" -> "Сканматик · применяемость"
            "scspec" -> "Scania · схема EBS 2.2, стр. 76"
            else -> "Jaltest · применяемость"
        }
        val next get() = when {
            source == "mpPart" || source == "scPart" ->
                "Кандидат для сверки с табличкой. По одному номеру нельзя выбрать адрес или исполнение блока."
            source == "man131" -> "Позиция схемы отдельно от адреса ЭБУ. Сверить X200 и поколение до выбора кабеля."
            source == "journal" || source == "usb" -> "Только для этой записи. Год из меню требует сверки."
            number != null -> "Проверить номер целиком, модификацию, схему и кабель. Адрес ЭБУ по номеру не определён."
            else -> "Вариант для сверки. Нужны маркировка, схема, открытие CDP+, адрес и ответ этого ЭБУ."
        }
        val key by lazy { norm("$scope $system $identifier $detail $origin") }
    }

    private val spaces = Regex("\\s+")
    private val separators = Regex("[. /×_-]+")
    private fun norm(s: String) = s.lowercase().replace("камаз","kamaz").replace("маз","maz")
        .replace("скания","scania").replace("ивеко","iveco").replace("ман ","man ")
        .replace("исузу","isuzu").replace("ситрак","sitrak").replace("шакман","shacman")
        .replace("вабко","wabco").replace("халдекс","haldex").replace("абс","abs")
        .replace("м240","m240").replace("м230","m230").replace("м20","m20")
        .replace(separators, "")
    fun byPart(number: String): Note? = byNumber[number]
    private val byNumber by lazy { rows.filter { it.number != null }.associateBy { it.identifier } }

    // Advisory lookup for typed trailer labels only. No transport or identity registration.
    private val trailerLabels by lazy {
        """4005000820|VCS II
4005000830|VCS II
4005000840|VCS II
4005000860|VCS II
4005000880|VCS II
4015000700|VCS II
4015000810|VCS II
4015000820|VCS II
4015000830|VCS II
4015000840|VCS II
4015000860|VCS II
4025000700|VCS II
4025000810|VCS II
4025000820|VCS II
4025000830|VCS II
4025000840|VCS II
4025000860|VCS II
4461080310|VCS
4461080320|VCS
4461080350|VCS
4461080400|VCS
4461080410|VCS
4461080450|VCS
4461220700|TEBS-E / TEBS-E Light
4461220800|TEBS-E / TEBS-E Light
4461451002|TEBS-D
4462907000|TEBS-E / TEBS-E Light
4471080850|VCS II
4481080850|VCS II
4801020007|TEBS-D
4801020100|TEBS-D
4801020107|TEBS-D
4801020140|TEBS-D
4801020147|TEBS-D
4801020150|TEBS-D
4801020200|TEBS-D
4801020307|TEBS-E / TEBS-E Light
4801020310|TEBS-E / TEBS-E Light
4801020330|TEBS-E / TEBS-E Light
4801020340|TEBS-E / TEBS-E Light
4801020350|TEBS-E / TEBS-E Light
4801020360|TEBS-E / TEBS-E Light
4801020370|TEBS-E
4801020380|TEBS-E
4801020390|TEBS-E
4801020400|TEBS-E
4801020410|TEBS-E
4801020420|TEBS-E
4801020430|TEBS-E
4801020440|TEBS-E
4801020450|TEBS-E
4801020460|TEBS-E
4801020470|TEBS-E
4801020480|TEBS-E
4801020490|TEBS-E
4801020500|TEBS-E
4801020510|TEBS-E
4801020520|TEBS-E
4801020530|TEBS-E
4801020540|TEBS-E
4801020550|TEBS-E
4801020560|TEBS-E
4801020570|TEBS-E
4801020580|TEBS-E
4801020590|TEBS-E
4801020607|TEBS-E / TEBS-E Light
4801020610|TEBS-E / TEBS-E Light
4801020650|TEBS-E / TEBS-E Light
4801020670|TEBS-E
4801020680|TEBS-E
4801020690|TEBS-E
4801020700|TEBS-E
4801020710|TEBS-E
4801020720|TEBS-E
4801020730|TEBS-E
4801020740|TEBS-E
4801020750|TEBS-E
4801020760|TEBS-E
4801020770|TEBS-E
4801020780|TEBS-E
4801020790|TEBS-E
4801020810|TEBS-E
4801020820|TEBS-E
4801020830|TEBS-E
4801020850|TEBS-E
4801020860|TEBS-E
4801020870|TEBS-E
4801020880|TEBS-E""".lineSequence().associate { line ->
            val number = line.substringBefore('|')
            number to Note("WABCO · прицеп", line.substringAfter('|'), number,
                if (line.substringAfter('|').startsWith("TEBS-E"))
                    "Сверьте маркировку. В Mini проверка связи через передний ISO 7638. Жёлтая боковая розетка Premium использует другой кабель."
                else "Подсказка по каталогу ПО. Сверьте исполнение модуля и кабель по документации изготовителя.",
                "asTrailerLabel")
        }
    }
    fun find(text: String): List<Note> {
        val q = text.trim()
        if (q.isEmpty() || q.length > 100 || q.any { it in ":>*" }) return emptyList()
        val key = norm(q)
        if (key.isEmpty()) return emptyList()
        if (key.length == 11 && key.first() == 'a' && key.drop(1).all(Char::isDigit))
            return rows.filter { it.source == "mpPart" && norm(it.identifier) == key }
        if (key.length == 10 && key.all(Char::isDigit) && byPart(key) == null &&
            q.all { it in '0'..'9' || it in " .-" }) {
            trailerLabels[key]?.let { return listOf(it) }
        }
        if (key.all(Char::isDigit) && key.length >= 9) return byPart(key)?.let { listOf(it) }
            ?: rows.filter { if (it.source == "mpPart") key == it.identifier.drop(1)
                else it.number == null && key in norm(it.identifier) }
        val terms = q.split(spaces).map { norm(it+" ") }.filter { it.isNotBlank() }
        if (terms.isEmpty()) return emptyList()
        val dotted = "5.x" in q.lowercase()
        return rows.filter { row -> (!dotted || "5.X" in row.identifier) && terms.all { term ->
            when {
                term in listOf("94", "114") && "scania" in terms -> row.scope == "Scania $term"
                term == "5490" -> "5490" in row.scope.split(' ')
                term == "maz" -> row.scope == "МАЗ"
                row.source == "mpPart" && term.length >= 9 && term.all(Char::isDigit) -> term == row.identifier.drop(1)
                term.length >= 9 && term.all(Char::isDigit) -> if (row.number != null) term == row.number else term in norm(row.identifier)
                else -> term in row.key
            }
        } }
    }

    private data class PgrField(val address: String, val size: Int, val offset: Int,
                                val digits: String, val family: String) {
        val hex = digits.map { it.code.toString(16) }.joinToString("")
        fun note() = Note("Scania PGR · архив", "$address · $family", digits,
            "1A 80 · семь цифр со смещения $offset в ответе длиной $size байт. Назначение поля требует сверки.", "scPart")
    }
    private val fields by lazy {
        listOf(
            PgrField("00", 362, 18, "2057081", "EMS S6 · DC1224 HPI"),
            PgrField("00", 378, 18, "2149121", "EMS S6 · DC13103 PDE"),
            PgrField("0B", 195, 18, "2029182", "BMS EBS5 · Knorr-Bremse"),
            PgrField("0B", 195, 18, "2029746", "BMS EBS5 · Knorr-Bremse"),
            PgrField("17", 265, 2, "2020196", "ICL2 C · Stoneridge"),
            PgrField("17", 265, 2, "2052210", "ICL2 C · Stoneridge"),
            PgrField("19", 119, 2, "2028441", "ACC1 · Климат"),
            PgrField("1E", 132, 2, "1943618", "VIS • CUV · Hella"),
            PgrField("1E", 132, 2, "1943668", "VIS • CUV · Hella"),
            PgrField("27", 163, 34, "2309730", "COO7x · Scania"),
            PgrField("27", 156, 34, "2161835", "COO7x · Scania"),
            PgrField("2F", 226, 2, "1851677", "ECAS CAN2 · WABCO"),
            PgrField("30", 214, 2, "1941956", "APS · WABCO"),
            PgrField("30", 214, 2, "2148071", "APS · WABCO")
        )
    }

    // Only after recordedProfile validated the address, length and family markers.
    // These are prefixes inside longer fields. Never expose the adjacent data.
    fun pgrCandidate(address: String, replyHex: String): String? =
        fields.singleOrNull { it.address == address && it.size * 2 == replyHex.length &&
            replyHex.startsWith(it.hex, it.offset * 2) }?.digits

    // Fields: scope, component, designation or part, diagnostic evidence, source key in PROJECT_MAP.
    val rows: List<Note> by lazy {
        listOf(
            """WABCO|ABS D · 6S/6M|4460034030|ISO 9141|w11702
WABCO|ABS D · 6S/6M|4460034040|ISO 9141|w11702
WABCO|ABS D · 6S/6M|4460034080|SAE J1587|w11702
WABCO|ABS D · 6S/6M|4460034090|SAE J1587|w11702
WABCO|ABS E Universal · 6S/6M|4460037100|ISO 9141|w11702
WABCO|ABS E Universal · 6S/6M|4460037130|KWP2000|w11702
WABCO|ABS E Universal · 4S/4M|4460037350|SAE J1587|w11702
WABCO|ABS E Universal · 6S/6M|4460037470|SAE J1587|w11702
WABCO|ABS E Universal · 4S/4M|4460037490|KWP2000|w11702
WABCO|ABS E Universal · 4S/4M|4460037610|SAE J1939|w11702
WABCO|ABS E Universal · 6S/6M|4460037620|SAE J1939|w11702
WABCO|ABS E · 4S/4M|4460037650|KWP2000|w11702
WABCO|ABS E Universal · 6S/6M|4460037680|KWP2000|w11702
WABCO|ABS E4.5 · 6S/6M|4460037690|KWP2000|w11702
WABCO|ABS E8 Universal · 4S/4M|4460038270|UDS ISO 14229|w11702
WABCO|ABS E8 Universal · 6S/6M|4460038290|UDS ISO 14229|w11702
WABCO|ABS E8 Universal · 6S/6M|4460038300|UDS ISO 14229|w11702
WABCO|ABS Universal · 4S/4M|4460038320|UDS ISO 14229|w11702
WABCO|ABS E8 Universal · 4S/4M|4460038330|UDS ISO 14229|w11702
WABCO|ABS E8 Universal · 6S/6M|4460038360|UDS ISO 14229|w11702
WABCO|ABS D Basic · 4S/4M|4460043100|ISO 9141|w11702
WABCO|ABS D Basic · 4S/4M|4460043130|SAE J1587|w11702
WABCO|ABS D Basic · 4S/3M|4460043140|KWP2000|w11702
WABCO|ABS D Basic · 4S/4M|4460043180|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460043200|SAE J1587|w11702
WABCO|ABS E Basic · 4S/4M|4460043240|ISO 9141|w11702
WABCO|ABS D Basic · 4S/3M|4460043300|ISO 9141|w11702
WABCO|ABS D Basic · 4S/4M|4460043320|KWP2000|w11702
WABCO|ABS E Basic · 4S/3M|4460043330|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M-Q|4460043340|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M-Q|4460043350|ISO 9141|w11702
WABCO|ABS SKN · 4S/4M|4460044020|CAN · сервис неизвестен|w11702
WABCO|ABS D · 4S/4M|4460044040|ISO 9141|w11702
WABCO|ABS D · 4S/4M|4460044060|ISO 9141|w11702
WABCO|ABS D · 4S/4M|4460044140|ISO 9141|w11702
WABCO|ABS D · 4S/4M|4460044160|ISO 9141|w11702
WABCO|ABS D · 4S/4M|4460044200|SAE J1587|w11702
WABCO|ABS D · 4S/4M|4460044260|SAE J1587|w11702
WABCO|ABS D · 4S/4M|4460044270|ISO 9141|w11702
WABCO|ABS D · 4S/4M|4460044280|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M|4460046010|SAE J1587|w11702
WABCO|ABS E Basic · 4S/4M|4460046020|SAE J1587|w11702
WABCO|ABS E Basic · 4S/4M|4460046060|KWP2000|w11702
WABCO|ABS E · 4S/4M|4460046070|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M|4460046080|SAE J1587|w11702
WABCO|ABS E Basic · 4S/3M|4460046100|SAE J1587|w11702
WABCO|ABS E Basic · 4S/4M|4460046120|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460046160|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M|4460046170|ISO 9141|w11702
WABCO|ABS E2 Basic · 4S/4M|4460046210|KWP2000|w11702
WABCO|ABS E2 Basic · 4S/4M|4460046300|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460046310|ISO 9141|w11702
WABCO|ABS E Basic · 4S/4M|4460046340|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460046360|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460046370|KWP2000|w11702
WABCO|ABS E Basic · 4S/4M|4460046430|KWP2000|w11702
WABCO|ABS E4 Basic · 4S/4M|4460046440|KWP2000|w11702
WABCO|ABS E4 Basic · 4S/4M|4460046450|KWP2000|w11702
WABCO|ABS E4.5 Basic · 4S/4M|4460046460|KWP2000|w11702
WABCO|ABS E4.5 Basic · 4S/4M|4460046470|UDS ISO 14229 или KWP2000|w11702
WABCO|ABS E4 Basic · 4S/4M|4460046530|KWP2000|w11702
WABCO · MAN|ECAS 4×2 Ratio|4460553010|ПО для диагностики · JED|w20997
WABCO · MAN|ECAS 4×2 Ratio|4460553020|ПО для диагностики · JED|w20997
WABCO · Iveco|ECAS 4×2 Ratio|4460553070|ПО для диагностики · JED|w20997
WABCO · DAF|ECAS 4×2|4460553110|ПО для диагностики · KWP K|w20997
WABCO · Leyland / DAF|ECAS 4×2|4460553120|ПО для диагностики · KWP K|w20997
WABCO · Iveco|ECAS 6×2 DV|4460554020|ПО для диагностики · JED|w20997
WABCO · Renault|ECAS 6×2 Ratio|4460554030|ПО для диагностики · JED|w20997
WABCO · DAF|ECAS 6×2 Ratio|4460554050|ПО для диагностики · JED|w20997
WABCO · Scania|ECAS 6×2 DV|4460554060|ПО для диагностики · JED|w20997
WABCO · Nissan Diesel|ECAS 6×2 DV|4460554070|ПО для диагностики · JED|w20997
WABCO · Mitsubishi|ECAS 6×2 DV|4460554080|ПО для диагностики · JED|w20997
WABCO · MAN|ECAS 6×2 Ratio|4460554090|ПО для диагностики · JED|w20997
WABCO · MAN|ECAS 4×2 VL CAN|4461700030|ПО для диагностики · KWP K|w20997
WABCO · Mercedes-Benz Axor|ECAS 4×2 VL CAN|4461700250|ПО для диагностики · ENR MB|w20997
WABCO · MAN|ECAS 6×2 CAN|4461700530|ПО для диагностики · JED / KWP K|w20997
WABCO · Mercedes-Benz Axor|ECAS 6×2 CAN|4461700550|ПО для диагностики · ENR MB|w20997
WABCO · DAF|ECAS 4×2/2P CAN2|4461702180|ПО для диагностики · CAN2|w20997
WABCO · Hyundai|ECAS 6×2 CAN2|4461702250|ПО для диагностики · CAN2|w20997
WABCO · Iveco|ECAS 4×2 CAN2|4461702290|ПО для диагностики · CAN2|w20997""",
            """WABCO · Iveco|ECAS 6×2 CAN2|4461702300|ПО для диагностики · CAN2|w20997
WABCO · Iveco|ECAS 4×2 CAN2|4461702310|ПО для диагностики · не указано|w20997
WABCO · Iveco|ECAS 6×2 CAN2|4461702320|ПО для диагностики · не указано|w20997
WABCO · КамАЗ|ECAS 6×2 CAN2|4461702330|ПО для диагностики · CAN2|w20997
WABCO · прицеп|TEBS E Basic|4801020300|Маркировка модуля · проверить путь DIAG или ISO 7638|wbasic
WABCO · прицеп|TEBS E Premium|4801020600|Маркировка модуля · проверить путь DIAG или ISO 7638|wprem
WABCO · прицеп|TEBS E Premium PEM|4801020630|Маркировка модуля · проверить путь DIAG или ISO 7638|wpem
Haldex · прицеп|EB+ Gen3|823008001|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823008101|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823008111|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823008213|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823008291|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823034001|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823034101|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823034111|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823034213|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Haldex · прицеп|EB+ Gen3|823034291|Маркировка сборки · сверить исполнение и разъём DIAG|halcat
Scania 94|Двигатель|EDC MS5|Уточнить по версии ЭБУ|sc94
Scania 94|Двигатель|EDC MS6.2|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|ABS CP12 Gamma 3E|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|ABS D|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|ABS I8|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|EBS 2.0|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|EBS 2.1|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|EBS 2.2|Уточнить по версии ЭБУ|sc94
Scania 94|Тормоза|RET|Уточнить по версии ЭБУ|sc94
Scania 94|КПП|Opticruise|Уточнить по версии ЭБУ|sc94
Scania 94|КПП|WTEC III Allison|Уточнить по версии ЭБУ|sc94
Scania 94|Подвеска|ELC 4×2|Уточнить по версии ЭБУ|sc94
Scania 94|Подвеска|ELC Gen 2|Уточнить по версии ЭБУ|sc94
Scania 94|Подвеска|ELC Gen 2.1|Уточнить по версии ЭБУ|sc94
Scania 94|Координатор|COO|Уточнить по версии ЭБУ|sc94
Scania 114|Двигатель|EDC MS5|Уточнить по версии ЭБУ|sc114
Scania 114|Двигатель|EDC MS6.2|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|ABS CP12 Gamma 3E|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|ABS D|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|ABS I8|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|EBS 2.0|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|EBS 2.1|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|EBS 2.2|Уточнить по версии ЭБУ|sc114
Scania 114|Тормоза|RET|Уточнить по версии ЭБУ|sc114
Scania 114|КПП|Opticruise|Уточнить по версии ЭБУ|sc114
Scania 114|Подвеска|ELC 4×2|Уточнить по версии ЭБУ|sc114
Scania 114|Подвеска|ELC Gen 2|Уточнить по версии ЭБУ|sc114
Scania 114|Подвеска|ELC Gen 2.1|Уточнить по версии ЭБУ|sc114
Scania 114|Координатор|COO|Уточнить по версии ЭБУ|sc114
Scania · схема EBS 2.2|Тормоза|E43-A / C56 DIA|По схеме EBS 2.2 · линии L и K. Разъём C56 внутри проводки. Нужна отдельная схема розетки.|scspec
MAN TGX 2006–2013|Тормоза|EBS 5|CAN|man06
MAN TGX 2006–2013|Тормоза|EBS 5|K-line|man06
MAN TGX 2006–2013|Тормоза|EBS 5.X|CAN|man06
MAN TGX 2006–2013|Тормоза|EBS 5.X|K-line|man06
MAN TGX 2013–2020|Тормоза|EBS 5|CAN|man13
MAN TGX 2013–2020|Тормоза|EBS 5|K-line|man13
MAN TGX 2013–2020|Тормоза|EBS 5.X|CAN|man13
MAN TGX 2013–2020|Тормоза|EBS 5.X|K-line|man13
IVECO Stralis AS Euro 4/5/EEV с 2007|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Нейтрализация|Denoxtronic 2.1|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Тормоза|ABS D/E|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Тормоза|ABS E|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Тормоза|EBS 2|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Тормоза|Intarder 3 EST-52|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Тормоза|Intarder 3 EST-54|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|КПП|Eurotronic 2|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|BC2|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|FFM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|RFM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|CM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|EM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|IC|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|DDM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Кузов и приборы|PDM|Уточнить по версии ЭБУ|stralis
IVECO Stralis AS Euro 4/5/EEV с 2007|Подвеска|ECAS|CAN|stralis
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Нейтрализация|Denoxtronic 2.1|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Тормоза|ABS 6|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|КПП|Eurotronic 2|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|КПП|AS Tronic Lite|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|КПП|SA 3|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|IBC3|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|MET|Уточнить по версии ЭБУ|eurocargo""",
            """IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|EM|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|IC|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|DDM|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Кузов и приборы|PDM|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Подвеска|ECAS|CAN|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Подвеска|ECAS|KWP|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Подвеска|ECAS 4×2 Ratio|Уточнить по версии ЭБУ|eurocargo
IVECO Eurocargo Euro 4/5/EEV 2008–2013|Подвеска|ECAS 6×2 DV|Уточнить по версии ЭБУ|eurocargo
DAF XF105|Двигатель|DMCI|Уточнить по версии ЭБУ|xf
DAF XF105|Тормоза|EBS 2|CAN|xf
DAF XF105|Тормоза|EST-52|Уточнить по версии ЭБУ|xf
DAF XF105|Электроника|VIC-2|Уточнить по версии ЭБУ|xf
DAF XF105|Электроника|VIC-3|Уточнить по версии ЭБУ|xf
DAF XF105|Электроника|BBM|Уточнить по версии ЭБУ|xf
DAF XF105|Электроника|ECAS-4|Уточнить по версии ЭБУ|xf
CNHTC Sinotruk SITRAK C7H|Двигатель|EDC17CV44|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Двигатель|MD1CE868|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Двигатель|EMS OH6|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Двигатель|FEUP Continental|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Двигатель|E-Controls LNG|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Тормоза|ABS E|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Тормоза|EBS 3|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Шасси и кузов|CBCU|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Шасси и кузов|VCU|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Шасси и кузов|ECAS|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|КПП|TraXon|Уточнить по версии ЭБУ|sino
CNHTC Sinotruk SITRAK C7H|Нейтрализация|SCR|Уточнить по версии ЭБУ|sino
Shacman F3000 Weichai|Двигатель|EDC17CV44 + DNOX|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Двигатель|WISE 12|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Двигатель|WISE 13|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Двигатель|WISE 15|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|shwf
Shacman F3000 Weichai|Нейтрализация|DCU|Уточнить по версии ЭБУ|shwf
Shacman F3000 Cummins|Двигатель|ECM Cummins|Уточнить по версии ЭБУ|shcf
Shacman F3000 Cummins|Тормоза|ABS D/E|Уточнить по версии ЭБУ|shcf
Shacman F3000 Cummins|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|shcf
Shacman X5000 Weichai|Двигатель|EDC17CV44 + DNOX|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Двигатель|WISE 12|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Двигатель|WISE 13|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Двигатель|WISE 15|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Тормоза|EBS 3|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Тормоза|EBS 5|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Тормоза|EBS 5.X|KWP|shwx
Shacman X5000 Weichai|Тормоза|EBS 5.X|UDS|shwx
Shacman X5000 Weichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|shwx
Shacman X5000 Weichai|Нейтрализация|DCU|Уточнить по версии ЭБУ|shwx
FAW J6P/JH6/J6M Euro 3 Xichai|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Двигатель|FEUP|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS VIE/Kormee|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS 8|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS 8.X|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS E|CAN|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Тормоза|ABS E|K-line|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|КПП|TECU|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|КПП|TraXon|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Подвеска|ECAS SORL|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Подвеска|ECAS 4×2|KWP|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Кузов и шлюз|BCM|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Xichai|Кузов и шлюз|GWM|Уточнить по версии ЭБУ|faw3x
FAW J6P/JH6/J6M Euro 3 Weichai|Двигатель|EDC7UC31|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS VIE/Kormee|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS 8|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS 8.X|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS E|CAN|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Тормоза|ABS E|K-line|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|КПП|TECU|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|КПП|TraXon|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Подвеска|ECAS SORL|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Подвеска|ECAS 4×2|KWP|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Кузов и шлюз|BCM|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6/J6M Euro 3 Weichai|Кузов и шлюз|GWM|Уточнить по версии ЭБУ|faw3w
FAW J6P/JH6 Euro 5 Xichai|Двигатель|EDC16UC40|Уточнить по версии ЭБУ|faw5x""",
            """FAW J6P/JH6 Euro 5 Xichai|Двигатель|EDC17CV44|KWP|faw5x
FAW J6P/JH6 Euro 5 Xichai|Двигатель|EDC17CV44|UDS|faw5x
FAW J6P/JH6 Euro 5 Xichai|Двигатель|FEUP Continental|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6 Euro 5 Xichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6 Euro 5 Xichai|Тормоза|ABS VIE/Kormee|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6 Euro 5 Xichai|Тормоза|ABS E|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6 Euro 5 Xichai|КПП|TECU|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6 Euro 5 Xichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|faw5x
FAW J6P/JH6/J6M Euro 5 Weichai|Двигатель|EDC17CV44 + DNOX|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Двигатель|WISE 12|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Двигатель|WISE 13|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Двигатель|WISE 15|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS D/E|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS VIE/Kormee|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS 8|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS 8.X|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS E|CAN|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|ABS E|K-line|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|EBS 5|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|EBS 5.X|KWP|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Тормоза|EBS 5.X|UDS|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|КПП|TECU|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|КПП|TraXon|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Подвеска|ECAS CAN2|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Подвеска|ECAS SORL|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Кузов и шлюз|BCM|Уточнить по версии ЭБУ|faw5w
FAW J6P/JH6/J6M Euro 5 Weichai|Кузов и шлюз|GWM|Уточнить по версии ЭБУ|faw5w
Renault Trucks T V4 Euro 6 с 2013|Шасси|VMCU|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Шасси|BBM|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Шасси|CCIOM|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Шасси|CIOM/SCIM|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Пневматика|APM EAC 2.5|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Пневматика|APM|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Тормоза|EBS 7|Уточнить по версии ЭБУ|renT
Renault Trucks T V4 Euro 6 с 2013|Нейтрализация|ACM + RET|Уточнить по версии ЭБУ|renT
Mitsubishi Fuso Canter 4P10 с 2012|Двигатель|EDC MD1|Уточнить по версии ЭБУ|fuso12
Mitsubishi Fuso Canter 4P10 с 2012|Другие блоки|ABS|Уточнить по версии ЭБУ|fuso12
Mitsubishi Fuso Canter 4P10 с 2012|Другие блоки|SSAM|Уточнить по версии ЭБУ|fuso12
Mitsubishi Fuso Canter 4P10 с 2012|Другие блоки|EZGO|Уточнить по версии ЭБУ|fuso12
Mitsubishi Fuso Canter 4P10 с 2012|Другие блоки|ISS|Уточнить по версии ЭБУ|fuso12
Mitsubishi Fuso Canter 4P10 с 2012|Другие блоки|ICUC|Уточнить по версии ЭБУ|fuso12
Isuzu Forward F · Япония 4HK1 2010–2013|КПП|Smoother|K-line|isF10
Isuzu Forward F · Япония 4HK1 2010–2013|Тормоза|ABS/ASR гидравлика|Уточнить по версии ЭБУ|isF10
Isuzu Forward F · Япония 4HK1 2010–2013|Другие блоки|BCM|Уточнить по версии ЭБУ|isF10
Isuzu Forward F · Япония 4HK1 2010–2013|Другие блоки|ECS|Уточнить по версии ЭБУ|isF10
Isuzu Forward F · Япония 4HK1 2010–2013|Другие блоки|SRS|Уточнить по версии ЭБУ|isF10
Isuzu Forward F · Япония 4HK1 2014–2020|Помощь водителю|AEBS/LDWS|Уточнить по версии ЭБУ|is16
Isuzu Forward F · Япония 4HK1 2014–2020|Помощь водителю|Camera VAT|Уточнить по версии ЭБУ|is16
Isuzu Forward F · Япония 4HK1 2014–2020|Помощь водителю|LDWS/VAT|Уточнить по версии ЭБУ|is16
Isuzu ELF N 4HK1-TC с 2024|Тормоза|EBS 5.X|KWP|isN24
Isuzu ELF N 4HK1-TC с 2024|Тормоза|EBS 5.X|UDS|isN24
Isuzu ELF N 4HK1-TC с 2024|Тормоза|EBS 5X GEN|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC с 2024|Помощь водителю|FLC20|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC с 2024|Помощь водителю|FLC25|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC с 2024|Помощь водителю|FLR21|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC с 2024|Помощь водителю|FLR25|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC с 2024|Помощь водителю|SLR25|Уточнить по версии ЭБУ|isN24
Isuzu ELF N 4HK1-TC Euro 6|Помощь водителю|AEBS OnGuard Plus|Уточнить по версии ЭБУ|isN
Isuzu ELF N 4HK1-TC Euro 6|Помощь водителю|AEBS/LDWS|Уточнить по версии ЭБУ|isN
Isuzu ELF N 4HK1-TC Euro 6|Помощь водителю|Camera VAT|Уточнить по версии ЭБУ|isN
Isuzu ELF N 4HK1-TC Euro 6|Помощь водителю|LDWS/VAT|Уточнить по версии ЭБУ|isN
КамАЗ|Двигатель|Элара 50.3763|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|М230.E3|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|М240|Уточнить по версии ЭБУ|kam
КамАЗ|Тормоза|WABCO ABS D+/E|KWP2000|kam
КамАЗ|Тормоза|WABCO ABS E+ E4/E8|CAN|kam
КамАЗ|Тормоза|Knorr-Bremse ABS 6|Уточнить по версии ЭБУ|kam
КамАЗ|Адаптация|ADM2|Уточнить по версии ЭБУ|kam
КамАЗ|Адаптация|ADM3|Уточнить по версии ЭБУ|kam
КамАЗ|Адаптация|CPC4-IMO-ECAN|Уточнить по версии ЭБУ|kam
КамАЗ|Адаптация|FLA|Уточнить по версии ЭБУ|kam
КамАЗ|Нейтрализация|SCR Detronic MGS|Уточнить по версии ЭБУ|kam
КамАЗ|Нейтрализация|SCR Emitec GEN UDA2|Уточнить по версии ЭБУ|kam
МАЗ|Двигатель|Элара 50.3763|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|М230.E3|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|М240|Уточнить по версии ЭБУ|maz
МАЗ|Тормоза|WABCO ABS D/E|KWP2000|maz
МАЗ|Тормоза|WABCO ABS E+ E4/E8|CAN|maz
МАЗ|Тормоза|Knorr-Bremse ABS 6|Уточнить по версии ЭБУ|maz
МАЗ|Адаптация|ADM2|Уточнить по версии ЭБУ|maz""",
            """МАЗ|Адаптация|ADM3|Уточнить по версии ЭБУ|maz
МАЗ|Адаптация|CPC4-IMO-ECAN|Уточнить по версии ЭБУ|maz
МАЗ|Адаптация|FLA|Уточнить по версии ЭБУ|maz
МАЗ|Нейтрализация|SCR Detronic MGS|Уточнить по версии ЭБУ|maz
МАЗ|Нейтрализация|SCR Emitec GEN3|Уточнить по версии ЭБУ|maz
КамАЗ|Двигатель|М20|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|М20v2|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|М20.21|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|Bosch MS6.1|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|740 EDC7UC31 P702|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|Cummins CM2150 ISBe / ISDe|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|Cummins CM2880|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|MR-PLD Euro 3|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|MR-PLD Euro 4/5|Уточнить по версии ЭБУ|kam
КамАЗ|Двигатель|MD1CE100|Уточнить по версии ЭБУ|kam
КамАЗ К5 Р6|Двигатель|М240.S1|CAN · проверить сервис отдельно|kam
КамАЗ|Тормоза|Knorr-Bremse EBS5s|Уточнить по версии ЭБУ|kam
КамАЗ|Тормоза|SORL CM4XL-25VI-EDB|Уточнить по версии ЭБУ|kam
КамАЗ|Подвеска|SORL ECAS|CAN|kam
КамАЗ 5490|Тормоза|WABCO EBS3|Уточнить по версии ЭБУ|kam
КамАЗ 5490|Тормоза|SORL EBS|Уточнить по версии ЭБУ|kam
КамАЗ 5490|Подвеска|WABCO ECAS 6×2 CAN2|Уточнить по версии ЭБУ|kam
КамАЗ 5490|Кузов|ЦБУЭ 211.3867000|Уточнить по версии ЭБУ|kam
КамАЗ 54901|Кузов|ЦБУЭ 213.3867000|Уточнить по версии ЭБУ|kam
КамАЗ 54901|Кузов|VC1CC006|Уточнить по версии ЭБУ|kam
КамАЗ|Кузов|CBCU3-E|Уточнить по версии ЭБУ|kam
КамАЗ|Кузов|ЦБУЭ 21.3867000|Уточнить по версии ЭБУ|kam
КамАЗ|Кузов|ЦБУЭ 215.3867000|Уточнить по версии ЭБУ|kam
КамАЗ|Кузов|РМДА 233.3867000|Только паспорт в графах ПС и ОШ|kam
КамАЗ|Кузов|CGW 36.37230000|Только паспорт в графах ПС и ОШ|kam
КамАЗ Компас|Кузов и тормоза|BCM|Уточнить по версии ЭБУ|kam
КамАЗ Компас|Кузов и тормоза|ICM|Уточнить по версии ЭБУ|kam
КамАЗ Компас|Кузов и тормоза|SORL CM-ESC|Уточнить по версии ЭБУ|kam
МАЗ|Двигатель|МД22|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|EDC7UC31 ММЗ-245.7E3 P_765|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|EDC7UC31 ММЗ-245.7E4 P_986|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|EDC7UC31 ЯМЗ-650/651/534/536|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|EDC17CV44/54 Weichai WP|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|CM2150|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|CM2220|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|MR Euro 3|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|MR Euro 4/5|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|MR CNG|Уточнить по версии ЭБУ|maz
МАЗ|Двигатель|WISE15C WP10H|Уточнить по версии ЭБУ|maz
МАЗ|Тормоза|WABCO EBS3|Уточнить по версии ЭБУ|maz
МАЗ|Тормоза|ЭКРАН ЭБК АДЮИ|Уточнить по версии ЭБУ|maz
МАЗ|Подвеска|WABCO ECAS 6×2|Уточнить по версии ЭБУ|maz
МАЗ|Подвеска|WABCO ECAS Truck|JED677|maz
МАЗ|Подвеска|ЭКРАН БЭУП АДЮИ.452925.002|Уточнить по версии ЭБУ|maz
МАЗ|Подвеска|Knorr-Bremse ELC 5|Уточнить по версии ЭБУ|maz
МАЗ|Адаптация|CPC/FR CPC1|Уточнить по версии ЭБУ|maz
ГАЗ|Двигатель|Cummins CM2220 ISF 2.8 / 3.8|Уточнить по версии ЭБУ|gaz
ГАЗ|Двигатель|MD1CS089 Foton FD25|Уточнить по версии ЭБУ|gaz
ГАЗ|Двигатель|EDC7 ММЗ-Д245 или ЯМЗ-534|Уточнить по версии ЭБУ|gaz
ГАЗ|Двигатель|EDC17 ММЗ-Д245 или ЯМЗ-534|Уточнить по версии ЭБУ|gaz
ГАЗ|Двигатель|Westport WP580 ЯМЗ-534/536 CNG|Уточнить по версии ЭБУ|gaz
ГАЗ|Тормоза|WABCO ABS D+/E|Уточнить по версии ЭБУ|gaz
ГАЗ|Тормоза|Knorr-Bremse ABS 6|Уточнить по версии ЭБУ|gaz
ГАЗ|Тормоза|Knorr-Bremse ABS8|Уточнить по версии ЭБУ|gaz
ГАЗ|Тормоза|SORL ABS Type80|Уточнить по версии ЭБУ|gaz
ГАЗ|Тормоза|SORL CM4XL-25VI-EDB|Уточнить по версии ЭБУ|gaz
ГАЗ ГАЗель NN / Соболь NN|Кузов|BCM A31R33.3765100|Уточнить по версии ЭБУ|gaz
ГАЗ ГАЗель NN / Соболь NN|Кузов|UHM A31R33.3765X10|Уточнить по версии ЭБУ|gaz
ГАЗ ГАЗель Next 4|Безопасность|SRS Joyson A21R23.3763112|Уточнить по версии ЭБУ|gaz
Scania G 2011 · один сеанс Mini|Двигатель EMS S6, DC13103, PDE|18DA00FA → 18DAFA00|250 кбит/с · 5A 80 · 376 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|Knorr-Bremse BMS EBS5|18DA0BFA → 18DAFA0B|250 кбит/с · 5A 80 · 193 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|Приборы ICL2 C|18DA17FA → 18DAFA17|250 кбит/с · 5A 80 · 263 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|WABCO ECAS CAN2, задняя подвеска|18DA2FFA → 18DAFA2F|250 кбит/с · 5A 80 · 224 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|WABCO APS, обработка воздуха|18DA30FA → 18DAFA30|250 кбит/с · 5A 80 · 212 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|Hella CUV 1.00, видимость|18DA1EFA → 18DAFA1E|250 кбит/с · 5A 80 · 130 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|Scania COO7x, координатор|18DA27FA → 18DAFA27|250 кбит/с · 5A 80 · 154 байт данных · 57, по 10 байт на код|journal
Scania G 2011 · один сеанс Mini|Климат ACC|18DA19FA → 18DAFA19|250 кбит/с · 5A 80 · 117 байт данных · 57, по 10 байт на код|journal
Mercedes-Benz Actros MP3|MR · двигатель|A8 · тестер F2|Список A1 → E1 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|BS · тормоза|A4 · тестер F2|Список A1 → E1 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|GS · КПП|89 · тестер F2|Список A1 → E1 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|FR|02 · тестер F2|Список A1 → E1 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|GM|BA · тестер F2|Список 18 → 58 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|INS · приборы|15 · тестер F2|Список 18 → 58 · ответ Mini в одном сеансе|journal
Mercedes-Benz Actros MP3|EAPU · воздух|40 · тестер F2|Список 18 → 58 · ответ Mini в одном сеансе|journal
Isuzu ELF N · выбор 2016|ABS TK4-24|29 · тестер F1|6C · 19 D2 → 59 · список по USB. Для Bluetooth нужен повтор на машине.|usb""",
            """Isuzu Forward F · выбор 2016|4HK1|24A / 54A / 64A|Поля профиля 667 · 500 кбит/с · *255, нет данных ЭБУ|journal
Isuzu ELF N · выбор 2011|4HK1TS|7E0 / 5E8 / 7E8|Поля профиля 667 · 500 кбит/с · *255, нет данных ЭБУ|journal
Isuzu F / N|ABS ESC|28 · профиль 619|Нет ответа в записи. Профиль 29 применяется отдельно.|usb
Isuzu|КПП|7E2 / 5EA / 7EA|Поля профиля 667 · два ответа *255. Версия КПП не установлена.|usb""",
            """MAN · схема T131|Старая розетка X200|X200 · 4|KWP2000 · линия 16202 через X2544. Контакт 4 только в старом исполнении. В HD-OBD это масса.|man131
MAN · схема T131|Розетка X200 HD-OBD|X200 · 3|K-line · линия 16202. Контакт 4 — масса. Перед подключением сверить тип разъёма и кабеля.|man131
MAN · схема T131|Розетка X200 HD-OBD|X200 · CAN|6 · CAN High, линия 186. 14 · CAN Low, линия 185. Доступ конкретного блока нужно проверить.|man131
MAN · схема T131|Распределитель K-line|X2544|21 контакт · линия 16202. Путь сверить по исполнению жгута.|man131
MAN · схема T131|Двигатель EDC|A435|Элемент схемы K-line. Для версии EDC нужен ID.|man131
MAN · схема T131|Управление автомобилем FFR|A403|Шлюз между K-line и KWP по CAN в описанном варианте.|man131
MAN · схема T131|Подвеска ECAS|A143|ECAS показан на K-line. ECAS2 использует другой путь.|man131
MAN · схема T131|Бортовой компьютер ZBR2|A302|Линия диагностики через X2544.|man131
MAN · схема T131|Модуль заказчика KSM|A312|Линия диагностики через X2544.|man131
MAN · схема T131|Приборы|A407|Линия диагностики через X2544.|man131
MAN · схема T131|Дверь водителя|A451|Версия модуля уточняется по маркировке.|man131
MAN · схема T131|Дверь пассажира|A452|Версия модуля уточняется по маркировке.|man131
MAN · схема T131|Кондиционер|A474|Элемент схемы K-line.|man131
MAN · схема T131|Автономный воздушный отопитель|A483|Элемент схемы K-line.|man131
MAN · схема T131|Автономный жидкостный отопитель|A494|Элемент схемы K-line.|man131
MAN · схема T131|Подушки безопасности|A486|Только обозначение на схеме.|man131
MAN · схема T131|Подвеска|ECAS2|KWP по CAN через FFR A403. K-line на розетке не означает прямую линию к блоку.|man131
MAN · схема T131|Телематика|TBM|KWP по CAN через FFR A403. Проверить исполнение.|man131
MAN · схема T131|КПП AS Tronic lite|A590|KWP по CAN через FFR A403. Блок на силовом модуле КПП.|man131
Isuzu NQR75 · 4HK1|Диагностическая колодка|B-79|6, 14 и 16 не задействованы. Прямой OBD CAN не применять.|nqr35
Isuzu NQR75 · 4HK1|ABS · EHCU|B-79 / 2|Class 2 · последовательная линия ABS. Требуется отдельная проверка адаптера.|nqr35
Isuzu NQR75 · 4HK1|ECM · TCM · SRS|B-79 / 7|Keyword 2000 для Tech 2. Внутренний CAN между модулями не используется для диагностики Tech 2.|nqr58
Isuzu NQR75 · 4HK1|Помощь при трогании HSA|B-79 / 7|Keyword 82 по описанию обмена. Не назначать KWP2000 от двигателя.|nqr58
Isuzu NPR-HD · 2012 · 4HK1|ECM · TCM · DEF|DLC|Для указанных блоков диагностика по CAN 500 кбит/с.|npr12
Isuzu NPR-HD · 2012 · 4HK1|Внутренняя сеть|MIMAMORI|Работает в CAN, в этой схеме диагностического обмена по нему нет.|npr12
Isuzu México · модель 2020 · 4HK1|ECM|B31 / J105|CAN · B31 на 6 и 14, J105 на 20 и 21. Диагностический сервис по контактам не определяется.|isMx
Isuzu · один сеанс USB|Профиль без подтверждения блока|C0 · 619|Нет ответа. Назначение по адресу не подтверждено.|usb
Прицеп · один сеанс USB|TEBS · 125 кбит/с|18CEC8F1 / 18CEF1C8|66B · поле 0B. Открытие подтверждено адаптером. После 606T нет данных блока.|usb
Прицеп · один сеанс USB|TEBS · 125 кбит/с|18CEC8E8 / 18CEE8C8|66B · поле 0B. После 606T нет данных блока. Не переносить результат Knorr.|usb
Knorr-Bremse · прицеп · один сеанс USB|Тормоза TEBS|4F0 / 4F1|66C · 125 кбит/с. Ответ 62 00 00 09 02 11 0A. Пять записей перед маркером конца. Версия требует сверки.|usb
Mercedes-Benz Actros MP3 · архив|13 · F1 86|A0004463519|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|15 · F1 86|A0054463621|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|20 · F1 86|A0004463232|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|32 · F1 86|A0014461258|Совпадает с ответами по трём адресам BA, 32 и 98.|mpPart
Mercedes-Benz Actros MP3 · архив|3D · F1 86|A0004462761|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|40 · F1 86|A0004461664|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|91 · F1 86|A0014462717|Роль не определена. Варианты в меню расходятся.|mpPart
Mercedes-Benz Actros MP3 · архив|97 · F1 86|A9434460523|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|98 · F1 86|A0014461258|Совпадает с ответами по трём адресам BA, 32 и 98.|mpPart
Mercedes-Benz Actros MP3 · архив|9D · F1 86|A0004469429|Пять байтов BCD в ответе 62 F1 86 длиной 19 байт.|mpPart
Mercedes-Benz Actros MP3 · архив|BA · F1 86|A0014461258|Совпадает с ответами по трём адресам BA, 32 и 98.|mpPart"""
        ).flatMap { it.lines() }.map {
            val p = it.split('|')
            Note(p[0],p[1],p[2],p[3],p[4])
        } + fields.map { it.note() }
    }
}
