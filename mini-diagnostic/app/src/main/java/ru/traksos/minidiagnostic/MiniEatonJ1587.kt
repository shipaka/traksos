package ru.traksos.minidiagnostic

// Exact MID 130 ↔ SA 3 relations only. No expansion of unrelated SPN or FMI ranges.
// Eaton TRTS0930, individual Fault Code headings (notably 52 and 72).
// https://www.eaton.com/content/dam/eaton/products/transmissions/vehicle-transmissions/troubleshooting-guides/eaton-gen-3-autoshift-ultrashift-automated-transmission-troubleshooting-guide-trts-0930-en-us.pdf
// ServiceRanger TRTS0940 / TRTS0980: per-FC protocol tables, see source() below.
// For the six ECA chapters use Gen1 and Gen2. FC65 FMI 3 and 4 are specific to Gen2.
internal object MiniEatonJ1587 {
    data class Link(val key: String, val fc: Int, val kind: LegacyIdKind, val id: Int,
                    val spn: Int, val fmi: Int, val title: String, val gen2: Boolean) {
        val label get() = "FC $fc · $title" + if (gen2) " · ECA Gen2" else ""
        val pair get() = "J1587 MID 130 $kind $id ↔ J1939 SA 3 SPN $spn · FMI $fmi"
        fun source(): String {
            if (key == "gen") return "TRTS0930 · FC $fc"
            val book = if (key == "adv") "TRTS0980" else "TRTS0940"
            val suffix = if (gen2) "Gen2" else if (fc in listOf(16, 19, 64, 65, 66, 67)) "Gen1" else ""
            return "https://productinfo.serviceranger4.com/books/$book/lang/en-us/section/TS4080FC$fc$suffix"
        }
    }

    val entries: List<Link> by lazy {
        buildList {
            fun bind(model: Int, fc: Int, type: LegacyIdKind, id: Int, spn: Int, vararg modes: Int) {
                val key = listOf("gen", "plus", "adv")[model]
                for (fmi in modes) {
                    val match = MiniEatonShift.rows.singleOrNull { it.model == model && it.fc == fc &&
                        it.spn == spn && fmi in it.modes } ?: continue
                    add(Link(key, fc, type, id, spn, fmi, match.label,
                        model != 0 && fc == 65 && fmi in 3..4))
                }
            }
            bind(0, 13, LegacyIdKind.PID, 231, 751, 8, 11)
            bind(0, 14, LegacyIdKind.SID, 18, 751, 2, 3, 4, 5)
            bind(0, 14, LegacyIdKind.SID, 19, 751, 2, 3, 4, 5)
            bind(0, 15, LegacyIdKind.SID, 18, 751, 9)
            bind(0, 16, LegacyIdKind.SID, 248, 625, 2)
            bind(0, 18, LegacyIdKind.SID, 254, 520200, 9)
            bind(0, 19, LegacyIdKind.SID, 248, 520273, 9)
            bind(0, 22, LegacyIdKind.SID, 254, 563, 9, 14)
            bind(0, 26, LegacyIdKind.SID, 55, 522, 10)
            bind(0, 27, LegacyIdKind.SID, 55, 788, 7, 13)
            bind(0, 28, LegacyIdKind.SID, 52, 788, 3, 4, 5, 7)
            bind(0, 28, LegacyIdKind.SID, 55, 788, 3, 4, 5, 7)
            bind(0, 31, LegacyIdKind.SID, 218, 1485, 2, 3, 4, 5, 14)
            bind(0, 32, LegacyIdKind.PID, 43, 158, 2)
            bind(0, 33, LegacyIdKind.PID, 168, 168, 4)
            bind(0, 34, LegacyIdKind.PID, 168, 168, 14)
            bind(0, 35, LegacyIdKind.SID, 231, 639, 2)
            bind(0, 36, LegacyIdKind.SID, 231, 639, 14)
            bind(0, 37, LegacyIdKind.SID, 251, 627, 5)
            bind(0, 44, LegacyIdKind.SID, 54, 787, 3, 4, 5)
            bind(0, 45, LegacyIdKind.SID, 54, 787, 7)
            bind(0, 51, LegacyIdKind.SID, 60, 60, 2, 3, 4, 10)
            bind(0, 52, LegacyIdKind.SID, 59, 59, 2, 3, 4, 7)
            bind(0, 56, LegacyIdKind.PID, 161, 161, 2, 3, 4, 5, 10)
            bind(0, 57, LegacyIdKind.PID, 160, 160, 2, 3, 4, 5)
            bind(0, 58, LegacyIdKind.PID, 191, 191, 2, 3, 4, 5, 6, 8)
            bind(0, 61, LegacyIdKind.SID, 39, 772, 1, 5, 6, 12)
            bind(0, 63, LegacyIdKind.SID, 40, 773, 1, 5, 6, 12)
            bind(0, 71, LegacyIdKind.SID, 60, 560, 7)
            bind(0, 72, LegacyIdKind.SID, 59, 772, 7)
            bind(0, 73, LegacyIdKind.SID, 58, 781, 7)
            bind(0, 75, LegacyIdKind.SID, 60, 560, 14)
            bind(0, 81, LegacyIdKind.SID, 47, 780, 7)
            bind(0, 85, LegacyIdKind.SID, 18, 751, 12)
            bind(0, 99, LegacyIdKind.SID, 58, 781, 14)
            bind(1, 11, LegacyIdKind.SID, 254, 629, 12)
            bind(1, 12, LegacyIdKind.SID, 254, 629, 13)
            bind(1, 13, LegacyIdKind.SID, 231, 751, 8, 11)
            bind(1, 14, LegacyIdKind.SID, 18, 751, 2, 4, 5)
            bind(1, 14, LegacyIdKind.SID, 19, 752, 2, 4, 5, 14)
            bind(1, 15, LegacyIdKind.SID, 18, 751, 9)
            bind(1, 16, LegacyIdKind.SID, 248, 625, 2)
            bind(1, 17, LegacyIdKind.SID, 237, 1321, 3, 4, 14)
            bind(1, 19, LegacyIdKind.SID, 248, 520273, 9)
            bind(1, 21, LegacyIdKind.PID, 70, 70, 14)
            bind(1, 22, LegacyIdKind.PID, 49, 563, 9, 14)
            bind(1, 26, LegacyIdKind.SID, 55, 522, 10)
            bind(1, 27, LegacyIdKind.SID, 55, 522, 7, 13)
            bind(1, 33, LegacyIdKind.PID, 168, 168, 4)
            bind(1, 34, LegacyIdKind.PID, 168, 168, 14)
            bind(1, 35, LegacyIdKind.SID, 231, 639, 2)
            bind(1, 36, LegacyIdKind.SID, 231, 639, 14)
            bind(1, 37, LegacyIdKind.SID, 251, 627, 5)
            bind(1, 41, LegacyIdKind.SID, 35, 768, 7)
            bind(1, 41, LegacyIdKind.SID, 36, 769, 7)
            bind(1, 42, LegacyIdKind.SID, 37, 770, 7)
            bind(1, 42, LegacyIdKind.SID, 38, 771, 7)
            bind(1, 43, LegacyIdKind.SID, 35, 768, 3, 4, 5, 6, 8, 12)
            bind(1, 43, LegacyIdKind.SID, 36, 769, 3, 4, 5, 6, 8, 12)
            bind(1, 45, LegacyIdKind.SID, 54, 787, 7)
            bind(1, 46, LegacyIdKind.SID, 37, 770, 3, 4, 5, 6, 8, 12)
            bind(1, 46, LegacyIdKind.SID, 38, 771, 3, 4, 5, 6, 8, 12)
            bind(1, 51, LegacyIdKind.PID, 60, 60, 2, 3, 4, 10, 11)
            bind(1, 52, LegacyIdKind.PID, 59, 59, 2, 3, 4, 7, 10, 11)
            bind(1, 56, LegacyIdKind.PID, 161, 161, 2, 3, 4, 5)
            bind(1, 57, LegacyIdKind.PID, 160, 160, 2, 3, 4, 5)
            bind(1, 58, LegacyIdKind.PID, 191, 191, 2, 5, 6, 8, 10, 11)
            bind(1, 61, LegacyIdKind.SID, 39, 772, 1, 5, 6, 12)
            bind(1, 63, LegacyIdKind.SID, 40, 773, 1, 5, 6, 12)
            bind(1, 64, LegacyIdKind.PID, 34, 788, 2, 7, 12)
            bind(1, 65, LegacyIdKind.PID, 190, 5052, 2, 3, 4, 5)
            bind(1, 66, LegacyIdKind.PID, 34, 520271, 3, 4)
            bind(1, 67, LegacyIdKind.PID, 158, 520274, 3, 4)
            bind(1, 68, LegacyIdKind.SID, 227, 520321, 13, 14)
            bind(1, 71, LegacyIdKind.SID, 60, 560, 7, 11)
            bind(1, 72, LegacyIdKind.SID, 59, 772, 7)
            bind(1, 73, LegacyIdKind.SID, 58, 781, 7)
            bind(1, 75, LegacyIdKind.SID, 60, 560, 14)
            bind(1, 81, LegacyIdKind.SID, 47, 780, 7)
            bind(1, 83, LegacyIdKind.SID, 18, 751, 14)
            bind(1, 84, LegacyIdKind.SID, 18, 751, 13)
            bind(1, 85, LegacyIdKind.SID, 18, 751, 12)
            bind(1, 99, LegacyIdKind.SID, 58, 781, 12, 14)
            bind(2, 11, LegacyIdKind.SID, 254, 629, 12)
            bind(2, 12, LegacyIdKind.SID, 254, 629, 13)
            bind(2, 13, LegacyIdKind.SID, 231, 751, 8, 11)
            bind(2, 14, LegacyIdKind.SID, 18, 751, 2, 4, 5)
            bind(2, 14, LegacyIdKind.SID, 19, 752, 2, 4, 5, 14)
            bind(2, 15, LegacyIdKind.SID, 18, 751, 9)
            bind(2, 16, LegacyIdKind.SID, 248, 625, 2)
            bind(2, 17, LegacyIdKind.SID, 237, 1321, 3, 4, 14)
            bind(2, 19, LegacyIdKind.SID, 248, 520273, 9)
            bind(2, 21, LegacyIdKind.PID, 70, 70, 14)
            bind(2, 22, LegacyIdKind.PID, 49, 563, 9, 14)
            bind(2, 26, LegacyIdKind.SID, 55, 522, 10)
            bind(2, 27, LegacyIdKind.SID, 55, 522, 7, 13)
            bind(2, 33, LegacyIdKind.PID, 168, 168, 4)
            bind(2, 34, LegacyIdKind.PID, 168, 168, 14)
            bind(2, 35, LegacyIdKind.SID, 231, 639, 2)
            bind(2, 36, LegacyIdKind.SID, 231, 639, 14)
            bind(2, 37, LegacyIdKind.SID, 251, 627, 5)
            bind(2, 41, LegacyIdKind.SID, 35, 768, 7)
            bind(2, 41, LegacyIdKind.SID, 36, 769, 7)
            bind(2, 43, LegacyIdKind.SID, 35, 768, 3, 4, 5, 6, 8, 12)
            bind(2, 43, LegacyIdKind.SID, 36, 769, 3, 4, 5, 6, 8, 12)
            bind(2, 45, LegacyIdKind.SID, 54, 787, 7)
            bind(2, 51, LegacyIdKind.PID, 60, 60, 2, 3, 4, 10, 11)
            bind(2, 52, LegacyIdKind.PID, 59, 59, 2, 3, 4, 7, 10, 11)
            bind(2, 56, LegacyIdKind.PID, 161, 161, 2, 3, 4, 5)
            bind(2, 57, LegacyIdKind.PID, 160, 160, 2, 3, 4, 5)
            bind(2, 58, LegacyIdKind.PID, 191, 191, 2, 5, 6, 8, 10, 11)
            bind(2, 61, LegacyIdKind.SID, 39, 772, 1, 5, 6, 12)
            bind(2, 63, LegacyIdKind.SID, 40, 773, 1, 5, 6, 12)
            bind(2, 64, LegacyIdKind.PID, 34, 788, 2, 7, 12)
            bind(2, 65, LegacyIdKind.PID, 190, 5052, 2, 3, 4, 5)
            bind(2, 66, LegacyIdKind.PID, 34, 520271, 3, 4)
            bind(2, 67, LegacyIdKind.PID, 158, 520274, 3, 4)
            bind(2, 68, LegacyIdKind.SID, 227, 520321, 13, 14)
            bind(2, 71, LegacyIdKind.SID, 60, 560, 7, 11)
            bind(2, 72, LegacyIdKind.SID, 59, 772, 7)
            bind(2, 73, LegacyIdKind.SID, 58, 781, 7)
            bind(2, 75, LegacyIdKind.SID, 60, 560, 14)
            bind(2, 81, LegacyIdKind.SID, 47, 780, 7)
            bind(2, 83, LegacyIdKind.SID, 18, 751, 14)
            bind(2, 84, LegacyIdKind.SID, 18, 751, 13)
            bind(2, 85, LegacyIdKind.SID, 18, 751, 12)
            bind(2, 99, LegacyIdKind.SID, 58, 781, 12, 14)
        }
    }

    fun match(key: String, mid: Int, code: LegacyTruckDtc): List<Link> {
        if (mid != 130 || code.fmi == null || code.kind == LegacyIdKind.EXPANDED_UNRESOLVED) return emptyList()
        return entries.filter { it.key == key && it.kind == code.kind && it.id == code.identifier && it.fmi == code.fmi }
    }

    // Qualified numbers never match a different field (FC 35 vs SID 35).
    fun search(key: String, query: String): List<Link> {
        val fields = Regex("""(?i)\b(MID|SA|PID|SID|FMI|FC|SPN)\s*[:=]?\s*(\d+)\b""")
        val numbered = fields.findAll(query).map { it.groupValues[1].uppercase() to it.groupValues[2] }.toList()
        val words = Regex("[a-zа-яё]+|[0-9]+").findAll(fields.replace(query," ").lowercase()).map { it.value }.toList()
        return entries.filter { row ->
            val text = (row.pair + " " + row.label + " " + MiniJ1587Index.editions.getValue(row.key).name).lowercase()
            (key.isEmpty() || row.key == key) && numbered.all { (kind,n) ->
                when (kind) {
                    "MID" -> n == "130"
                    "SA" -> n == "3"
                    "FC" -> n == row.fc.toString()
                    "SPN" -> n == row.spn.toString()
                    "FMI" -> n == row.fmi.toString()
                    else -> row.kind.name == kind && n == row.id.toString()
                }
            } && words.all { part ->
                if (part.first().isDigit()) part in listOf(row.fc,row.id,row.fmi,row.spn,130,3).map { it.toString() }
                else part in text
            }
        }
    }
}
