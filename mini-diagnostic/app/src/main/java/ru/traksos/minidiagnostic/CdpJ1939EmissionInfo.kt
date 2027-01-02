package ru.traksos.minidiagnostic

/** Additional read-only DTC categories in the existing contextual CDP grammar.
 * ETI j1939-84, commit 0713c31ac6cc99b9202faad5f8205476bc254cef:
 * DM6/12/23/27/28 packet classes all extend DiagnosticTroubleCodePacket
 * (two lamp bytes, four-byte records); DiagnosticMessageModule uses GLOBAL_ADDR.
 * https://github.com/Equipment-and-Tool-Institute/j1939-84/tree/0713c31ac6cc99b9202faad5f8205476bc254cef/src/org/etools/j1939_84/bus/j1939/packets
 * These categories are not the active DM1 list or a vehicle-wide diagnosis.
 */
internal object CdpJ1939EmissionInfo {
    private const val MAX_PAYLOAD=1785
    private val categories=mapOf(
        65231 to "DM6 · ожидающие ошибки, связанные с выбросами",
        65236 to "DM12 · ошибки, связанные с включённым MIL",
        64949 to "DM23 · ошибки, ранее связанные с включённым MIL",
        64898 to "DM27 · все ожидающие ошибки",
        64896 to "DM28 · постоянные ошибки, связанные с выбросами"
    )
    private fun hex(value:Int)=value.toString(16).uppercase().padStart(2,'0')

    // AUTOSAR J1939Dcm R24-11 §§7.6.2.1, 7.7.4. DM4 carries length-delimited
    // snapshots, not a lamp header and a DTC list. Validate all sources first.
    private fun freeze(raw:String,sources:Set<Int>):List<String>? {
        if(raw.length !in 1..16384 || raw.any{it.code !in 32..126})return null
        val parts=raw.split('&',limit=65)
        if(parts.size>64)return null
        val byte=Regex("[0-9A-Fa-f]{2}")
        val seen=mutableSetOf<Int>()
        val rows=mutableListOf<String>()
        val title="DM4 · PGN 65229"
        var missing=0
        for(segment in parts){
            val part=segment.trim()
            if(part=="#"){missing++;continue}
            val tokens=part.removeSuffix("#").trimEnd().split(Regex(" +"),limit=MAX_PAYLOAD+2)
            if(tokens.size !in 6..MAX_PAYLOAD+1 || tokens.any{!byte.matches(it)})return null
            val sa=tokens.first().toInt(16)
            if(sa !in 0..253 || !seen.add(sa))return null
            val payload=ByteArray(tokens.size-1){tokens[it+1].toInt(16).toByte()}
            val frames=MiniJ1939Freeze.decode(MiniJ1939Freeze.DM4,payload) ?: return null
            if(sa !in sources)continue
            val prefix="$title · SA "+hex(sa)
            if(frames.isEmpty())rows.add("$prefix · сохранённых стоп-кадров нет")
            for((index,frame) in frames.withIndex()){
                val code=frame.code
                val spn=code.spn?.let{"SPN $it"} ?: "SPN не определён"
                rows.add("$prefix · стоп-кадр ${index+1} · $spn · FMI ${code.fmi}"+
                    " · счётчик повторений · "+(code.occurrence?.toString() ?: "недоступен")+
                    "\n"+frame.values.joinToString("\n"){MiniJ1939Freeze.describe(it)}+
                    frame.note?.let{"\n"+it}.orEmpty())
            }
        }
        val other=seen-sources
        if(other.isNotEmpty())rows.add("$title · источники вне DM1: "+other.joinToString{hex(it)})
        if(missing>0)rows.add("$title · ответ не получен × $missing")
        return rows
    }

    fun decode(pgn:Int,raw:String,sources:Set<Int>):List<String>? {
        if(sources.isEmpty() || sources.any{it !in 0..253})return null
        if(pgn==MiniJ1939Freeze.DM4)return freeze(raw,sources)
        val category=categories[pgn] ?: return null
        val title="$category · PGN $pgn"
        val reply=when(val parsed=CdpJ1939Envelope.parseLogical(raw)){
            CdpJ1939Reply.Invalid,CdpJ1939Reply.AdapterError -> return null
            CdpJ1939Reply.NoData -> return listOf("$title · ответ не получен · число кодов неизвестно")
            is CdpJ1939Reply.Data -> parsed
        }
        // Validate even unassociated sources before returning any decoded row.
        if(reply.ecus.any{it.bytes.size>MAX_PAYLOAD})return null
        val rows=mutableListOf<String>()
        val other=mutableListOf<Int>()
        for(ecu in reply.ecus){
            if(ecu.source !in sources){other.add(ecu.source);continue}
            val prefix="$title · SA "+hex(ecu.source)
            val body=if(ecu.bytes.size==8 && ecu.bytes.takeLast(2)==listOf(255,255))
                ecu.bytes.dropLast(2) else ecu.bytes
            // Framing and SPN/FMI decoding remain owned by parseLogical.
            // Reuse its record classifier to distinguish zero from unavailable
            // and mixed lists without silently dropping the latter records.
            val records=body.drop(2).chunked(4).map(J1939DtcRecordBits::decode)
            if(records.isEmpty()){
                rows.add("$prefix · получено только состояние ламп · список кодов не получен")
                continue
            }
            if(records.singleOrNull()?.kind==J1939DtcRecordBits.Kind.ZERO){
                // Current lamps do not redefine a pending, previous or permanent
                // list. Never apply the DM1 lit-lamp contradiction rule here.
                rows.add("$prefix · кодов в этом списке: 0 · явная нулевая запись")
                continue
            }
            val counts=records.groupingBy{it.kind}.eachCount()
            val partial=records.any{it.kind!=J1939DtcRecordBits.Kind.MODERN}
            if(ecu.codes.isEmpty())rows.add("$prefix · состав списка не определён · число кодов неизвестно")
            else {
                rows.add("$prefix · декодировано кодов: "+ecu.codes.size+
                    if(partial)" · список частичный" else " · список кодов получен")
                for(code in ecu.codes)rows.add("$prefix · SPN "+code.spn+" · FMI "+code.fmi+
                    " · счётчик повторений: "+(code.occurrences?.toString() ?: "недоступен"))
            }
            counts[J1939DtcRecordBits.Kind.LEGACY]?.let{
                rows.add("$prefix · записей с прежним методом кодирования CM: $it · SPN не определён")
            }
            counts[J1939DtcRecordBits.Kind.UNAVAILABLE]?.let{
                rows.add("$prefix · записей с недоступным SPN: $it · коды не расшифрованы")
            }
            counts[J1939DtcRecordBits.Kind.FILLER]?.let{
                rows.add("$prefix · записей заполнения FF: $it · пустой список не подтверждён")
            }
            counts[J1939DtcRecordBits.Kind.ZERO]?.let{
                rows.add("$prefix · нулевых записей в составном списке: $it · пустой список не подтверждён")
            }
        }
        if(other.isNotEmpty())rows.add("$title · источники вне DM1: "+other.joinToString{hex(it)}+
            " · коды не привязаны к выбранным источникам")
        if(reply.noDataSegments>0)rows.add("$title · частей ответа без данных: "+reply.noDataSegments+
            " · полнота опроса не подтверждена")
        return rows
    }
}
