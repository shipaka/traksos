package ru.traksos.minidiagnostic

// Presentation of existing validated contextual replies only. A route and source
// remain part of the key; identical SPNs from different ECUs never merge.
internal data class J1939LiveKey(val route: String, val source: Int, val pgn: Int, val channel: String)
internal data class J1939LiveField(val key: J1939LiveKey, val title: String, val group: String, val spn: Int?, val unit: String)
internal data class J1939LiveValue(val field: J1939LiveField, val value: Double?)
internal data class J1939LiveBatch(val route: String, val pgn: Int, val timeMs: Long, val values: List<J1939LiveValue>,val pairedCycle:Int?=null)
internal data class J1939LivePoint(val timeMs: Long, val value: Double?)
internal data class J1939LiveSeries(val field: J1939LiveField, val points: List<J1939LivePoint>) {
    val latest get() = points.lastOrNull()
}
internal enum class J1939LiveSort(val title: String) {
    NAME("Название"), GROUP("Группа"), SPN("SPN"), VALUE("Значение (по единицам)")
}
internal object J1939LiveHistory {
    const val CAPACITY = 128
    const val MAX_CONTINUITY_MS = 2500L
    // Known measurement units from MiniParameterCatalog only; codes, positions,
    // statuses and unknown units remain point-only and do not compare numerically.
    private val measurementUnits=setOf("%","1/км","ppm","°","°C","А","В","Па/с","бар","г","г/с","г/ч",
        "кПа","км","км/л","км/ч","л","л/ч","м","м/с²","мг/цикл","мм","нед.","об","об/мин","рад","рад/с","с","ч")
    fun numericUnit(unit:String)=unit in measurementUnits

    fun <T> append(rows: List<T>, row: T): List<T> = (rows + row).takeLast(CAPACITY)

    fun series(batches: List<J1939LiveBatch>): List<J1939LiveSeries> {
        val retained = batches.takeLast(CAPACITY)
        val fields = retained.flatMap { it.values }.map { it.field }.distinctBy { it.key }
        val indexed=retained.groupBy { it.route to it.pgn }.mapValues { (_,rows) ->
            rows.map { batch -> batch.timeMs to batch.values.groupBy { it.field.key }.mapValues { (_,items) ->
                items.singleOrNull()?.value?.takeIf { it.isFinite() }
            } }
        }
        return fields.map { field ->
            val points = indexed[field.key.route to field.key.pgn].orEmpty().map { (time,values) ->
                J1939LivePoint(time, values[field.key])
            }
            J1939LiveSeries(field, points)
        }
    }

    fun sorted(series: List<J1939LiveSeries>, mode: J1939LiveSort): List<J1939LiveSeries> {
        val identity = compareBy<J1939LiveSeries>({ it.field.title }, { it.field.key.route },
            { it.field.key.source }, { it.field.key.pgn }, { it.field.key.channel })
        val comparator = when (mode) {
            J1939LiveSort.NAME -> identity
            J1939LiveSort.GROUP -> compareBy<J1939LiveSeries> { it.field.group }.then(identity)
            J1939LiveSort.SPN -> compareBy<J1939LiveSeries> { it.field.spn ?: Int.MAX_VALUE }.then(identity)
            // Numerical comparisons are strictly within a unit group. Unknown values
            // sort last in each unit and never compare against actual measurements.
            J1939LiveSort.VALUE -> compareBy<J1939LiveSeries> { it.field.unit }
                .thenBy { numericUnit(it.field.unit) && it.latest?.value == null }
                .thenByDescending { if(numericUnit(it.field.unit)) it.latest?.value ?: 0.0 else 0.0 }.then(identity)
        }
        return series.sortedWith(comparator)
    }

    // Only compatible measurements share a vertical axis. Even equal-unit values
    // from distinct route/source addresses stay separate (different physical ECUs).
    fun comparisonGroups(series: List<J1939LiveSeries>): List<List<J1939LiveSeries>> =
        series.groupBy { s ->
            val f=s.field
            listOf(f.key.route, f.key.source, f.unit, if (numericUnit(f.unit)) null else f.key)
        }.values.flatMap { it.chunked(6) }

    // Export the retained transport observations, not synthetic interpolation or
    // an inferred DTC reason. An absent observation remains an empty value.
    fun retainedCsv(series: List<J1939LiveSeries>, from:Long): String = buildString {
        appendLine("route,source_hex,pgn,spn,channel,title,group,unit,offset_ms,value,status")
        fun quoted(s:String):String {
            // Every string cell is quoted and spreadsheet formula prefixes escaped.
            val safe=if(s.firstOrNull() in listOf('=', '+', '-', '@', '\t', '\r')) "'"+s else s
            return "\""+safe.replace("\"", "\"\"")+"\""
        }
        for (s in series) for (point in s.points) {
            val f=s.field
            val value=point.value?.takeIf{it.isFinite()}
            appendLine(listOf(quoted(f.key.route),"0x"+f.key.source.toString(16).uppercase().padStart(2,'0'),
                f.key.pgn.toString(),f.spn?.toString().orEmpty(),quoted(f.key.channel),quoted(f.title),
                quoted(f.group),quoted(f.unit),(point.timeMs-from).coerceAtLeast(0).toString(),
                value?.toString().orEmpty(),if(value!=null)"AVAILABLE" else "UNAVAILABLE").joinToString(","))
        }
    }

    fun connects(before: J1939LivePoint, after: J1939LivePoint): Boolean =
        before.value != null && after.value != null && before.value.isFinite() && after.value.isFinite() &&
            after.timeMs > before.timeMs && after.timeMs - before.timeMs <= MAX_CONTINUITY_MS
}
