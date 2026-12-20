package ru.traksos.minidiagnostic

// Search inside the current selection only. SA is decimal unless prefixed by 0x.
internal class MiniEcuQuery(raw:String) {
    private val numbers=mutableListOf<Pair<String,Int?>>()
    val text=Regex("""(?i)(?<![\p{L}\d])(spn|fmi|sa)\s*[:=]?\s*(0x[0-9a-f]+|\d+)(?![\p{L}\d])""")
        .replace(raw){ match ->
            val (field,value)=match.destructured
            val number=if(value.startsWith("0x",true)) value.drop(2).toIntOrNull(16) else value.toIntOrNull()
            numbers.add(field.uppercase() to number)
            " "
        }.trim()

    fun matches(key:MiniFaultKey)=numbers.all { (field,n) ->
        when(field) {
            "SPN" -> key.spn==n
            "FMI" -> key.fmi==n
            "SA" -> key.source==n
            else -> false
        }
    }
}

internal fun miniSourceDisplay(source:Int):String =
    "SA "+source+" (0x"+source.toString(16).uppercase().padStart(2,'0')+")"

internal fun miniRecordedBlocks(faults:List<MiniFaultSummary>) =
    faults.groupBy{it.key.system}.entries.sortedWith(
        compareByDescending<Map.Entry<TruckSystem,List<MiniFaultSummary>>>{it.value.count{row->row.lastActive}}
            .thenByDescending{it.value.maxOf{row->row.lastMs}}
            .thenBy{it.key.name})
