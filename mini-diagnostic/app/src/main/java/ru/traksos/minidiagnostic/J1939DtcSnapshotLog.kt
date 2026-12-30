package ru.traksos.minidiagnostic

/**
 * Bounded derived observations, written only after the driver's complete
 * frame + silence validation. Route and source are not vehicle/ECU identity.
 * Raw TX/RX remains in the same journal; this is not a new wire format.
 */
internal object J1939DtcSnapshotLog {
    private const val LEGACY_PREVIEW = 24
    private const val PAGE_SIZE = 100
    private const val MAX_RECORDS = 447 // parser's bounded source payload
    private val summary = Regex("DTC ROUTE=([A-Z0-9_]+) READ=(DM1|DM2) STATE=(NO_DATA|INVALID|ADAPTER_ERROR|DATA)(?: SOURCES=([0-9]{1,2}) EMPTY=([0-9]{1,2}))?")
    private val source = Regex("DTC ROUTE=([A-Z0-9_]+) READ=(DM1|DM2) SA=([0-9]{1,3}) STATE=(COMPLETE|PARTIAL) COUNT=([0-9]{1,3}) UNRESOLVED=([0-9]{1,3}) CODES=([0-9/,-]+)(?: OFFSET=([0-9]{1,3}))?")
    private val code = Regex("([0-9]{1,6})/([0-9]{1,2})/([0-9]{1,3}|-)")

    fun rows(route: CdpJ1939Route, read: CdpEmissionRead, reply: CdpJ1939Reply, auto:Boolean=false): List<String> {
        require(!auto || (route==CdpJ1939Route.CAN_6_14_250 && read==CdpEmissionRead.DM1))
        require(read==CdpEmissionRead.DM1 || read==CdpEmissionRead.DM2)
        val head="DTC ROUTE=${if(auto) CdpJ1939Eobd.RESULT_KEY else route.name} READ=${read.name}"
        return when(reply) {
            CdpJ1939Reply.NoData -> listOf("$head STATE=NO_DATA")
            CdpJ1939Reply.Invalid -> listOf("$head STATE=INVALID")
            CdpJ1939Reply.AdapterError -> listOf("$head STATE=ADAPTER_ERROR")
            is CdpJ1939Reply.Data -> buildList {
                add("$head STATE=DATA SOURCES=${reply.ecus.size} EMPTY=${reply.noDataSegments}")
                for (ecu in reply.ecus) {
                    val state=if(j1939CompleteSourceList(ecu, read)) "COMPLETE" else "PARTIAL"
                    val count = ecu.codes.size
                    val pages = ecu.codes.chunked(PAGE_SIZE).ifEmpty { listOf(emptyList()) }
                    for ((page, records) in pages.withIndex()) {
                        val codes = records.joinToString(",") {
                            "${it.spn}/${it.fmi}/${it.occurrences ?: "-"}"
                        }.ifEmpty { "-" }
                        val suffix = if (count > LEGACY_PREVIEW) " OFFSET=${page * PAGE_SIZE}" else ""
                        add("$head SA=${ecu.source} STATE=$state COUNT=$count UNRESOLVED=${ecu.unresolvedRecords} CODES=$codes$suffix")
                    }
                }
            }
        }
    }

    /** Reuse the history parser's complete bounds and numeric validation.
     * Only the matched machine fields, never rendered prose, enter CSV. */
    internal fun validatedParts(row:String):List<String>?{
        if(render(row)==null)return null
        return (summary.matchEntire(row) ?: source.matchEntire(row))?.groupValues
    }

    private fun title(route: String, read: String): String? {
        if(route==CdpJ1939Eobd.RESULT_KEY)
            return if(read=="DM1")"J1939 · "+CdpJ1939Eobd.LABEL+" · DM1" else null
        val known=CdpJ1939Route.entries.singleOrNull { it.name==route } ?: return null
        return "J1939 · ${known.label} · $read"
    }

    /** Local derived row parser, with numeric/range validation. Never treat a
     * malformed row, a partial source or no data as an explicit zero result. */
    fun render(row: String): String? {
        if(row.length>2048) return null
        summary.matchEntire(row)?.let { m ->
            val g=m.groupValues
            val label=title(g[1],g[2])?:return null
            return when(g[3]) {
                "DATA" -> {
                    val count=g[4].toIntOrNull()?.takeIf{it in 1..64}?:return null
                    val empty=g[5].toIntOrNull()?.takeIf{it in 0..63 && it+count<=64}?:return null
                    "$label · источников $count · сегментов без данных $empty"
                }
                else -> {
                    if(g[4].isNotEmpty() || g[5].isNotEmpty())return null
                    val status=when(g[3]) {
                        "NO_DATA" -> "Нет данных; это не ноль ошибок"
                        "INVALID" -> "Неоднозначный или неверный ответ"
                        else -> "Ошибка адаптера; список не получен"
                    }
                    "$label · $status"
                }
            }
        }
        val m=source.matchEntire(row)?:return null
        val g=m.groupValues
        val label=title(g[1],g[2])?:return null
        val sa=g[3].toIntOrNull()?.takeIf{it in 0..253}?:return null
        val count=g[5].toIntOrNull()?.takeIf{it in 0..MAX_RECORDS}?:return null
        val unresolved=g[6].toIntOrNull()?.takeIf{it in 0..MAX_RECORDS-count}?:return null
        if(g[4]=="COMPLETE" && unresolved!=0)return null
        val tokens=if(g[7]=="-")emptyList() else g[7].split(',')
        val offset = g[8].toIntOrNull()
        if (offset == null) {
            if (tokens.size != minOf(count, LEGACY_PREVIEW)) return null
        } else {
            if (count <= LEGACY_PREVIEW || offset !in 0 until count || offset % PAGE_SIZE != 0) return null
            if (tokens.size != minOf(count - offset, PAGE_SIZE)) return null
        }
        val codes=tokens.map { token ->
            val c=code.matchEntire(token)?:return null
            val spn=c.groupValues[1].toIntOrNull()?.takeIf{it in 0..524286}?:return null
            val fmi=c.groupValues[2].toIntOrNull()?.takeIf{it in 0..31}?:return null
            val occ=c.groupValues[3]
            if(occ!="-" && (occ.toIntOrNull()?:-1) !in 0..126)return null
            "SPN $spn · FMI $fmi · OC ${if(occ=="-")"?" else occ} (кандидат)"
        }
        return buildString {
            append("$label · SA ${sa.toString(16).uppercase().padStart(2,'0')}")
            if(g[4]=="PARTIAL") append("\nНеполный ответ источника · неразобранных записей $unresolved")
            if(count==0) append(if(g[4]=="COMPLETE")
                "\nЯвная нулевая запись в ответе этого источника · не полный скан автомобиля"
                else "\nКоды не подтверждены; это не ноль ошибок")
            else {
                if (offset == null) append("\nРаспознано записей $count")
                else append("\nЗаписи ${offset + 1}–${offset + codes.size} из $count")
                for(line in codes) append('\n').append(line)
                if(offset == null && count>codes.size)append("\nПоказано ${codes.size} из $count; остальные в RX журнала")
            }
        }
    }
}
