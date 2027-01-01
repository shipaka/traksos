package ru.traksos.minidiagnostic

import java.util.Locale

enum class TruckOfflineProtocol(val title:String) {
    DM1("J1939 DM1 — активные"), DM2("J1939 DM2 — сохранённые"),
    J1587("J1708/J1587 PID 194 / 243 / 192"), UDS("UDS — готовый ответ"),
    CAN_CAPTURE("J1939 — запись CAN (DM1/DM2)")
}
enum class TruckReviewOutcome { RECORDS, EMPTY_OBSERVATION, COUNT_ONLY, NEGATIVE, UNSUPPORTED, INVALID, PARTIAL, NO_OBSERVATION }
data class TruckReview(val protocol:TruckOfflineProtocol, val outcome:TruckReviewOutcome,
    val source:String?, val rawHex:String?, val details:List<String>, val unknownCount:Int=0, val rawCapture:String?=null,val researchHints:List<MiniGapHint> = emptyList(),
    val identificationOnly:Boolean=false, val networkDetails:List<String> = emptyList())
object TruckOfflineReview {
    const val MAX_INPUT = 16384
    private fun hex(bytes:List<Int>)=bytes.joinToString("") { String.format(Locale.ROOT,"%02X",it) }
    fun decode(protocol:TruckOfflineProtocol, input:String, sourceText:String=""):TruckReview {
        fun invalid(reason:String,raw:String?=null,source:String?=null)=
            TruckReview(protocol,TruckReviewOutcome.INVALID,source,raw,listOf(reason))
        if(protocol==TruckOfflineProtocol.CAN_CAPTURE) return decodeCapture(input)
        if(input.length>MAX_INPUT) return invalid("Слишком длинный ввод")
        val s=input.trim()
        if(protocol==TruckOfflineProtocol.J1587 && s.lineSequence().firstOrNull()?.trim()=="PID192:")
            return decodeLegacySections(s)
        val compact=if(s.any(Char::isWhitespace)) {
            val tokens=s.split(Regex("\\s+"))
            if(tokens.any { it.length!=2 }) return invalid("Нужны пары HEX-символов")
            tokens.joinToString("")
        } else s
        if(compact.length !in 2..8190 || compact.length%2!=0 ||
            compact.any { it !in '0'..'9' && it !in 'A'..'F' && it !in 'a'..'f' })
            return invalid("Некорректный HEX")
        val raw=compact.uppercase(Locale.ROOT)
        val data=raw.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        fun result(outcome:TruckReviewOutcome,source:String?,details:List<String>,unknown:Int=0,hints:List<MiniGapHint> = emptyList())=
            TruckReview(protocol,outcome,source,raw,details,unknown,researchHints=hints)
        if(protocol==TruckOfflineProtocol.UDS && raw.startsWith("5942")) {
            val report=WwhTruckReport.decode(data)
                ?: return invalid("WWH-OBD 59 42 — проверьте длину, формат DTC (02/04) и повторы кодов",raw)
            fun byte(n:Int)=hex(listOf(n))
            val header="WWH-OBD · группа "+byte(report.group)+" · формат "+byte(report.format)+
                " · маска статуса "+byte(report.statusMask)+" · маска серьёзности "+byte(report.severityMask)
            if(report.entries.isEmpty()) return result(TruckReviewOutcome.EMPTY_OBSERVATION,null,
                listOf(header,"В ответе по этому фильтру нет записей. Другие системы не проверены."))
            return result(TruckReviewOutcome.RECORDS,null,listOf(header)+report.entries.map { row ->
                "DTC "+row.dtc.code+" · серьёзность "+byte(row.severity)+" · статус "+byte(row.dtc.statusByte)+
                    "\n"+TruckStatusEvidence.udsLines(row.dtc).joinToString("; ")
            },report.entries.size)
        }
        return when(protocol) {
            TruckOfflineProtocol.CAN_CAPTURE -> error("Capture handled before HEX decoding")
            TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2 -> {
                val sa=sourceText.trim().toIntOrNull()?.takeIf { it in 0..253 }
                    ?: return invalid("Укажите адрес источника J1939 (0–253, десятичный)",raw)
                val source="SA "+sa
                val pgn=if(protocol==TruckOfflineProtocol.DM1) 65226 else 65227
                val dm=TruckJ1939.decode(pgn,sa,data) ?: return invalid("Неполный или неверный ответ DM",raw,source)
                val rows=dm.codes.map {
                    val id=it.spn?.let { n -> "SPN "+n } ?: "SPN старого формата (не определён)"
                    val parameter=it.spn?.let(TruckStandardReference::spn)
                    val mode=TruckStandardReference.j1939FmiDisplay(it.fmi)
                    id+(parameter?.let { label -> " ("+label+")" }?:"")+" / FMI "+it.fmi+
                        (mode?.let { label -> " ("+label+")" }?:"")+" / повторов: "+(it.occurrence?.toString()?:"неизвестно")+
                        " / "+hex(it.raw)+(TruckSpnExtension.note(it.spn)?.let { note -> "\n"+note }?:"")
                }
                result(if(dm.explicitNoCodes) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    source,listOf("PGN "+pgn+"; лампы: "+hex(dm.lampBytes))+TruckStatusEvidence.lampLines(dm)+rows,dm.codes.size,MiniDiagnosticHints.j1939(dm))
            }
            TruckOfflineProtocol.J1587 -> legacyResult(TruckJ1587.decode(data),
                raw.takeUnless{data.getOrNull(1)==243.toByte()},null)
            TruckOfflineProtocol.UDS -> when(val t=UdsDtcDecoder.decode(data)) {
                is UdsDtcResponse.Invalid -> invalid(t.reason,raw)
                is UdsDtcResponse.Negative -> result(TruckReviewOutcome.NEGATIVE,null,listOf("NRC "+hex(listOf(t.reason)))+TruckStatusEvidence.negativeLines(t.reason),hints=MiniDiagnosticHints.nrc(t.reason))
                is UdsDtcResponse.Count -> result(TruckReviewOutcome.COUNT_ONLY,null,
                    listOf("Количество: "+t.count,"Формат: "+hex(listOf(t.formatIdentifier)),"Маска: "+hex(listOf(t.availabilityMask))))
                is UdsDtcResponse.Report -> result(
                    if(t.records.isEmpty()) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    null,listOf("Маска: "+hex(listOf(t.availabilityMask)))+t.records.map {
                        it.code+" / "+when(it.classification) {
                            DtcStatus.ACTIVE -> "активная"
                            DtcStatus.STORED -> "сохранённая"
                            DtcStatus.UNKNOWN -> "статус неизвестен"
                        }+" / "+it.raw().rawHex+"\n"+TruckStatusEvidence.udsLines(it).joinToString("; ")
                    },t.records.size,MiniDiagnosticHints.bounded(t.records.mapNotNull{MiniDiagnosticHints.uds(it.raw().rawHex)}))
            }
        }
    }

    private fun legacyResult(t:LegacyTruckCapture,raw:String?,capture:String?):TruckReview {
        val protocol=TruckOfflineProtocol.J1587
        return when(t) {
            is LegacyTruckCapture.Component -> TruckReview(protocol,TruckReviewOutcome.RECORDS,
                "MID "+t.mid,null,listOf("PID 243 · отправитель MID "+t.mid+" · компонент MID "+t.subject,
                    "Марка "+t.make.ifBlank{"не указана"}+" · модель "+t.model.ifBlank{"не указана"},
                    "Серийный номер скрыт. Список ошибок по этому ответу определить нельзя."),
                identificationOnly=true)
            is LegacyTruckCapture.Invalid -> TruckReview(protocol,TruckReviewOutcome.INVALID,null,raw,
                listOf(t.reason),rawCapture=capture)
            is LegacyTruckCapture.Unsupported -> TruckReview(protocol,TruckReviewOutcome.UNSUPPORTED,null,raw,
                listOf(t.reason),rawCapture=capture)
            is LegacyTruckCapture.Table -> {
                val rows=t.codes.map {
                    val id=if(it.kind==LegacyIdKind.EXPANDED_UNRESOLVED) "Неизвестный расширенный ID "+it.identifier
                        else it.kind.name+" "+it.identifier
                    val mode=it.fmi?.let(TruckStandardReference::j1587Fmi)
                    val subject=MiniProtocolLabels.label(t.mid,it.kind,it.identifier)
                    id+" / FMI "+(it.fmi?.toString()?:"не определён")+
                        (mode?.let { label -> " ("+label+")" }?:"")+" / "+
                        (if(it.active) "активная" else "неактивная по записи PID 194")+" / повторов: "+
                        (it.occurrence?.toString()?:"неизвестно")+" / "+hex(it.raw)+
                        (subject?.let{label->"\nJ1587 · "+label+" · сверьте исполнение блока"}.orEmpty())
                }
                val header=if(capture!=null) listOf("PID 192: собран один список PID 194; модель ЭБУ не подтверждена") else emptyList()
                TruckReview(protocol,if(t.codes.isEmpty()) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    "MID "+t.mid,raw,header+rows,t.codes.size,rawCapture=capture,researchHints=MiniDiagnosticHints.j1587(t))
            }
        }
    }

    // Explicit header disambiguates one frame per line from arbitrary line
    // breaks in a single-frame hexadecimal input. Never merge separate lists.
    private fun decodeLegacySections(input:String):TruckReview {
        val protocol=TruckOfflineProtocol.J1587
        fun invalid(reason:String)=TruckReview(protocol,TruckReviewOutcome.INVALID,null,null,listOf(reason))
        val lines=input.lines().drop(1)
        if(lines.size !in 2..16 || lines.any{it.isBlank()}) return invalid("Нужны 2–16 отдельных кадров PID 192")
        val frames=mutableListOf<ByteArray>()
        for(line in lines) {
            val t=line.trim()
            val parts=t.split(Regex("\\s+"))
            val compact=if(parts.size==1) t else {
                if(parts.any{it.length!=2}) return invalid("Нужны пары HEX-символов в каждой строке")
                parts.joinToString("")
            }
            if(compact.length !in 14..42 || compact.length%2!=0 ||
                compact.any{it !in '0'..'9' && it !in 'A'..'F' && it !in 'a'..'f'})
                return invalid("Некорректный HEX кадра PID 192")
            frames.add(compact.chunked(2).map{it.toInt(16).toByte()}.toByteArray())
        }
        return legacyResult(TruckJ1587.decodeSections(frames),null,
            input.takeUnless{frames.any{it[3]==243.toByte()}})
    }

    // One capture / physical bus. Strict normalized text, not an Autocom native export.
    // Each nonblank row: decimal milliseconds, eight hex CAN ID digits, 1..8 hex bytes.
    private fun decodeCapture(input:String):TruckReview {
        val protocol=TruckOfflineProtocol.CAN_CAPTURE
        fun invalid(reason:String)=TruckReview(protocol,TruckReviewOutcome.INVALID,null,null,listOf(reason))
        val parsed=when(val value=TruckCanCapture.parse(input)){
            is TruckCanCapture.Parsed.Invalid -> return invalid(value.reason)
            is TruckCanCapture.Parsed.Valid -> value
        }
        val frames=parsed.frames
        val claims=TruckClaimEvidence()
        frames.forEach{claims.accept(it.id,it.payload)}
        val events=TruckCanCapture.observe(frames)
        val details=mutableListOf<String>()
        parsed.skippedStandard?.let{details.add("Импорт candump: пропущено стандартных кадров 11 бит: "+it+
            ". Сохранена нормализованная запись; исходный файл храните отдельно.")}
        details.addAll(claims.globalLines())
        val hints=linkedSetOf<MiniGapHint>()
        var unknown=0
        var incomplete=0
        var complete=0
        // Preserve the observations; count distinct pairs separately for each SA and DM kind.
        fun codeKey(code:TruckDtc):String =
            code.spn?.let{"SPN:$it:${code.fmi}"} ?: "LEGACY:"+hex(code.raw.take(3))+":"+code.fmi
        val bySource=events.groupBy{event->when(event){
            is TruckCaptureEvent.Complete->event.report.sourceAddress
            is TruckCaptureEvent.Incomplete->event.sourceAddress
        }}.toSortedMap()
        if(claims.hasAmbiguity())details.add("Конфликт или неполнота заявок NAME; принадлежность кодов не подтверждена.")
        for((sa,sourceEvents) in bySource){
            val reports=sourceEvents.filterIsInstance<TruckCaptureEvent.Complete>().map{it.report}
            val active=reports.filter{it.kind==TruckDmKind.ACTIVE}
            val previous=reports.filter{it.kind==TruckDmKind.PREVIOUS}
            fun distinctCodes(items:List<TruckDm>)=items.flatMap{it.codes}.map(::codeKey).distinct().size
            details.add("Источник SA $sa — модель ЭБУ не подтверждена")
            details.add("DM1: сообщений ${active.size}, различных наблюдаемых кодов ${distinctCodes(active)}; DM2: сообщений ${previous.size}, различных наблюдаемых кодов ${distinctCodes(previous)}; неполных: "+sourceEvents.count{it is TruckCaptureEvent.Incomplete})
            details.addAll(claims.lines(sa))
            if(active.map{dm->dm.codes.map(::codeKey).toSet()}.distinct().size>1)
                details.add("Список DM1 менялся внутри записи. Текущее состояние не установлено.")
            if(previous.map{dm->dm.codes.map(::codeKey).toSet()}.distinct().size>1)
                details.add("Список DM2 менялся внутри записи; история не является единым снимком.")
            for(event in sourceEvents) when(event) {
            is TruckCaptureEvent.Incomplete -> {
                incomplete++
                details.add("SA "+event.sourceAddress+" / PGN "+event.pgn+" / неполный: "+event.reason)
            }
            is TruckCaptureEvent.Complete -> {
                complete++
                val report=event.report
                MiniDiagnosticHints.j1939(report).forEach{if(hints.size<MiniDiagnosticHints.LIMIT)hints.add(it)}
                details.add("SA "+report.sourceAddress+" / "+report.kind.name+" / "+event.transport+" / лампы: "+hex(report.lampBytes))
                details.addAll(TruckStatusEvidence.lampLines(report))
                if(report.explicitNoCodes) details.add("Пустой ответ только этого источника")
                for(code in report.codes) {
                    unknown++
                    val label=code.spn?.let { TruckStandardReference.spn(it) }
                    details.add("SPN "+(code.spn?.toString()?:"старый формат")+
                        (label?.let { " ("+it+")" }?:"")+" / FMI "+code.fmi+
                        (TruckStandardReference.j1939FmiDisplay(code.fmi)?.let { " ("+it+")" }?:"")+
                        " / повторов: "+(code.occurrence?.toString()?:"неизвестно")+" / "+hex(code.raw))
                    TruckSpnExtension.note(code.spn)?.let { details.add(it) }
                }
            }
        }
        }
        val outcome=when {
            incomplete>0 || claims.hasAmbiguity() -> TruckReviewOutcome.PARTIAL
            unknown>0 -> TruckReviewOutcome.RECORDS
            complete>0 -> TruckReviewOutcome.EMPTY_OBSERVATION
            else -> TruckReviewOutcome.NO_OBSERVATION
        }
        return TruckReview(protocol,outcome,null,null,
            listOf("Кадров: "+frames.size+"; полных ответов: "+complete+"; неполных: "+incomplete+"; источников: "+bySource.size,
                "Исторические наблюдения по адресам, не подтверждение моделей ЭБУ и не перечень всех неисправностей.")+details,
            unknown,frames.joinToString("\n"){it.normalized},hints.toList(),
            networkDetails=MiniFreezeCapture.review(frames,events,claims.hasAmbiguity()))
    }
}
