package ru.traksos.minidiagnostic

import java.util.Locale

// One declared bus per input. Only complete DM reports and validated ISO-TP
// lists are counted. Hints cannot configure a VCI or identify a physical ECU.
internal data class TruckProtocolEvidence(
    val normalized:String, val extendedText:String, val dm:List<TruckDm>, val incompleteDm:Int,
    val uds:Map<String,Set<String>>, val partialIds:Set<String>, val standardCount:Int
) {
    val details:List<String> get()=buildList {
        dm.groupBy{it.kind}.forEach{(kind,reports)->
            val label=if(kind==TruckDmKind.ACTIVE)"DM1" else "DM2"
            add("J1939 · $label · полных сообщений ${reports.size} · SA "+
                reports.map{it.sourceAddress}.distinct().sorted().joinToString())
        }
        if(incompleteDm>0)add("Незавершённых сообщений J1939 · $incompleteDm")
        uds.forEach{(id,forms)->add("ISO-TP · $id · "+forms.joinToString()+" · полный список в записи")}
        if(partialIds.isNotEmpty())add("Есть также неполные или иные ответы · "+partialIds.joinToString())
        if(dm.isEmpty() && uds.isEmpty())add("Полных списков DM1, DM2, UDS или WWH-OBD не найдено. Состояние памяти неизвестно.")
        if(dm.isNotEmpty() && standardCount>0)add("Для J1939 отдельно учитываются только кадры 29 бит. Кадров 11 бит · $standardCount")
        add("Контакты и скорость по этим кадрам не определяются. Сверьте адреса ответов с источником записи.")
    }
    companion object {
        private val row=Regex("""([0-9]{1,15})\s+([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})((?:\s+[0-9A-Fa-f]{2}){1,8})""")
        fun reviewText(format:AutocomRecordedFormat,input:String,source:String):AutocomRecordedResult {
            require(format==AutocomRecordedFormat.UDS_ISOTP || format==AutocomRecordedFormat.J1939_CAPTURE)
            val evidence=inspect(input)
            val j1939=format==AutocomRecordedFormat.J1939_CAPTURE
            val projection=when {
                evidence==null -> input
                !j1939 -> evidence.normalized
                evidence.extendedText.isBlank() -> return AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,
                    listOf("Нет расширенных кадров для разбора J1939"))
                else -> evidence.extendedText
            }
            val result=AutocomRecordedRouter.review(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,format,projection,source)
            if(!j1939 || evidence==null || evidence.standardCount==0)return result
            return result.copy(details=listOf("Для J1939 пропущено кадров 11 бит · "+evidence.standardCount)+result.details)
        }
        fun inspect(input:String):TruckProtocolEvidence? {
            if(input.length !in 1..TruckOfflineReview.MAX_INPUT)return null
            val text=if(input.trimStart().startsWith("("))TruckCandumpImport.allFrames(input).normalized?:return null else input
            val lines=text.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
            if(lines.size !in 1..512)return null
            var last=-1L
            val extended=mutableListOf<String>()
            val byId=linkedMapOf<String,MutableList<String>>()
            for(line in lines) {
                val m=row.matchEntire(line)?:return null
                val time=m.groupValues[1].toLong()
                if(time<last)return null
                last=time
                val id=m.groupValues[2].uppercase(Locale.ROOT)
                val n=id.toIntOrNull(16)?:return null
                if(id.length==3) {
                    if(n>0x7FF)return null
                    if(n in 0x7E8..0x7EF)byId.getOrPut(id){mutableListOf()}.add(line)
                }else{
                    if(n>0x1FFFFFFF)return null
                    extended.add(line)
                    if(CdpCanAddressEvidence.physicalShape(n,true) && (n ushr 8 and 255)==0xF1 &&
                        (n and 255)<254)byId.getOrPut(id){mutableListOf()}.add(line)
                }
            }
            val events=if(extended.isEmpty())emptyList() else {
                val capture=TruckCanCapture.parse(extended.joinToString("\n")) as? TruckCanCapture.Parsed.Valid?:return null
                TruckCanCapture.observe(capture.frames)
            }
            val uds=linkedMapOf<String,MutableSet<String>>()
            val partial=linkedSetOf<String>()
            // Reuse the existing assembler, retaining 11/29-bit width, sequence
            // numbers and timeouts. A first frame or just an ID cannot qualify.
            for((id,frames) in byId){
                val result=TruckIsoTpCapture.inspect(frames.joinToString("\n"),id){key,wwh->
                    uds.getOrPut(key){linkedSetOf()}.add(if(wwh)"WWH-OBD 59 42" else "UDS 59 02")
                }
                if(result.outcome==AutocomRecordedOutcome.REJECTED)return null
                if(result.outcome==AutocomRecordedOutcome.PARTIAL)partial.add(id)
            }
            return TruckProtocolEvidence(text,extended.joinToString("\n"),events.filterIsInstance<TruckCaptureEvent.Complete>().map{it.report},
                events.count{it is TruckCaptureEvent.Incomplete},uds,partial,lines.size-extended.size)
        }
    }
}
