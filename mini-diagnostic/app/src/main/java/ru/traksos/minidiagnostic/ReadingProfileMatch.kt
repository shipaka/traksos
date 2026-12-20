package ru.traksos.minidiagnostic

// Only numeric readings with a known PGN/SPN pair can open the reference.
internal object ReadingProfileMatch {
    private val known=MiniJ1939Parameters.signals.associate { it.spn to it.pgn } + (4154 to 61444)
    private val group=Regex("""\bPGN (\d{4,5})\b""")
    private val signal=Regex("""\bSPN (\d+) · """)
    fun links(row:String):List<Pair<String,String>> {
        val pgn=group.find(row)?.groupValues?.get(1)?.toIntOrNull()?:return emptyList()
        return row.lineSequence().mapNotNull{line->
            val result=signal.find(line)?:return@mapNotNull null
            val spn=result.groupValues[1].toIntOrNull()?:return@mapNotNull null
            if(known[spn]!=pgn || line.contains("недоступно"))return@mapNotNull null
            val label=line.substring(result.range.first)
            val value=label.substringAfterLast(" · ").substringBefore(' ').replace(',','.').toDoubleOrNull()
            if(value?.isFinite()!=true)return@mapNotNull null
            label to "pgn=$pgn spn=$spn"
        }.distinct().toList()
    }
}