package ru.traksos.minidiagnostic

import java.util.Locale

enum class TruckOfflineProtocol(val title:String) {
    DM1("J1939 DM1 — активные"), DM2("J1939 DM2 — сохранённые"),
    J1587("J1708/J1587 PID 194"), UDS("UDS — готовый ответ"),
    CAN_CAPTURE("J1939 — запись CAN (DM1/DM2)")
}
enum class TruckReviewOutcome { RECORDS, EMPTY_OBSERVATION, COUNT_ONLY, NEGATIVE, UNSUPPORTED, INVALID, PARTIAL, NO_OBSERVATION }
data class TruckReview(val protocol:TruckOfflineProtocol, val outcome:TruckReviewOutcome,
    val source:String?, val rawHex:String?, val details:List<String>, val unknownCount:Int=0, val rawCapture:String?=null,val researchHints:List<MiniGapHint> = emptyList(), val dmEvents:List<TruckCaptureEvent> = emptyList())
object TruckOfflineReview {
    const val MAX_INPUT = 16384
    private fun hex(bytes:List<Int>)=bytes.joinToString("") { String.format(Locale.ROOT,"%02X",it) }
    fun decode(protocol:TruckOfflineProtocol, input:String, sourceText:String=""):TruckReview {
        fun invalid(reason:String,raw:String?=null,source:String?=null)=
            TruckReview(protocol,TruckReviewOutcome.INVALID,source,raw,listOf(reason))
        if(protocol==TruckOfflineProtocol.CAN_CAPTURE) {
            if (!input.trimStart().startsWith("(")) return decodeCapture(input)
            val converted = TruckCandumpImport.normalize(input)
            val normalized = converted.normalized ?: return invalid(converted.issue ?: "Некорректная запись candump")
            val reviewed = decodeCapture(normalized)
            return reviewed.copy(details = listOf("Импорт candump: одна шина; время приведено к мс; пропущено 11-битных кадров: " + converted.skippedStandard) + reviewed.details)
        }
        if(input.length>MAX_INPUT) return invalid("Слишком длинный ввод")
        val s=input.trim()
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
                    val mode=TruckStandardReference.j1939Fmi(it.fmi)
                    id+(parameter?.let { label -> " ("+label+")" }?:"")+" / FMI "+it.fmi+
                        (mode?.let { label -> " ("+label+")" }?:"")+" / повторов: "+(it.occurrence?.toString()?:"неизвестно")+
                        " / "+hex(it.raw)+(TruckSpnExtension.note(it.spn)?.let { note -> "\n"+note }?:"")
                }
                result(if(dm.explicitNoCodes) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    source,listOf("PGN "+pgn+"; лампы: "+hex(dm.lampBytes))+TruckStatusEvidence.lampLines(dm)+rows,dm.codes.size,MiniDiagnosticHints.j1939(dm))
            }
            TruckOfflineProtocol.J1587 -> when(val t=TruckJ1587.decode(data)) {
                is LegacyTruckCapture.Invalid -> invalid(t.reason,raw)
                is LegacyTruckCapture.Unsupported -> result(TruckReviewOutcome.UNSUPPORTED,null,listOf(t.reason))
                is LegacyTruckCapture.Table -> result(
                    if(t.codes.isEmpty()) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    "MID "+t.mid,t.codes.map {
                        val id=if(it.kind==LegacyIdKind.EXPANDED_UNRESOLVED) "Неизвестный расширенный ID "+it.identifier
                            else it.kind.name+" "+it.identifier
                        val mode=it.fmi?.let(TruckStandardReference::j1587Fmi)
                        id+" / FMI "+(it.fmi?.toString()?:"не определён")+
                            (mode?.let { label -> " ("+label+")" }?:"")+" / "+
                            (if(it.active) "активная" else "неактивная по записи PID 194")+" / повторов: "+
                            (it.occurrence?.toString()?:"неизвестно")+" / "+hex(it.raw)
                    },t.codes.size,MiniDiagnosticHints.j1587(t))
            }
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

    // One capture / physical bus. Strict normalized text, not an Autocom native export.
    // Each nonblank row: decimal milliseconds, eight hex CAN ID digits, 1..8 hex bytes.
    private fun decodeCapture(input:String):TruckReview {
        val protocol=TruckOfflineProtocol.CAN_CAPTURE
        fun invalid(reason:String)=TruckReview(protocol,TruckReviewOutcome.INVALID,null,null,listOf(reason))
        if(input.length>MAX_INPUT) return invalid("Слишком длинная запись CAN")
        val lines=input.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        if(lines.isEmpty() || lines.size>512) return invalid("Нужно от 1 до 512 кадров")
        val receiver=TruckJ1939Bam()
        val addressed=TruckJ1939Cmdt()
        val claimEvidence=TruckClaimEvidence()
        val events=mutableListOf<TruckCaptureEvent>()
        var previous=-1L
        val normalized=mutableListOf<String>()
        for((index,line) in lines.withIndex()) {
            val tokens=line.split(Regex("\\s+"))
            fun bad()=invalid("Некорректный кадр CAN: строка "+(index+1))
            if(tokens.size !in 3..10) return bad()
            val timestamp=tokens[0].takeIf { it.matches(Regex("[0-9]{1,15}")) }?.toLongOrNull() ?: return bad()
            if(timestamp<previous) return bad()
            val id=tokens[1].takeIf { it.matches(Regex("[0-9A-Fa-f]{8}")) }?.toLongOrNull(16)
                ?.takeIf { it<=0x1FFFFFFF }?.toInt() ?: return bad()
            val bytes=tokens.drop(2)
            if(bytes.any { !it.matches(Regex("[0-9A-Fa-f]{2}")) }) return bad()
            val payload=bytes.map { it.toInt(16).toByte() }.toByteArray()
            claimEvidence.accept(id,payload)
            events.addAll(receiver.accept(id,true,true,payload,timestamp))
            events.addAll(addressed.accept(id,true,true,payload,timestamp))
            previous=timestamp
            normalized.add(tokens.joinToString(" ").uppercase(Locale.ROOT))
        }
        events.addAll(receiver.finish())
        events.addAll(addressed.finish())
        val details=mutableListOf<String>()
        val hints=linkedSetOf<MiniGapHint>()
        var unknown=0
        var incomplete=0
        var complete=0
        // Keep observations from each source together, but retain their original
        // order within that source. An address is not proof of ECU identity.
        val bySource = events.groupBy { event -> when(event) {
            is TruckCaptureEvent.Complete -> event.report.sourceAddress
            is TruckCaptureEvent.Incomplete -> event.sourceAddress
        } }.toSortedMap()
        for ((sa, sourceEvents) in bySource) {
            val reports = sourceEvents.filterIsInstance<TruckCaptureEvent.Complete>().map { it.report }
            val active = reports.filter { it.kind == TruckDmKind.ACTIVE }
            val previousReports = reports.filter { it.kind == TruckDmKind.PREVIOUS }
            fun distinctCodes(observations: List<TruckDm>): Int =
                observations.flatMap { it.codes }.map { code ->
                    if (code.spn != null) "SPN:${code.spn}:${code.fmi}"
                    else "LEGACY:" + hex(code.raw.take(3)) + ":" + code.fmi
                }.distinct().size
            details.add("Источник SA $sa — модель ЭБУ не подтверждена")
            details.add("DM1: сообщений ${active.size}, различных наблюдаемых кодов ${distinctCodes(active)}; DM2: сообщений ${previousReports.size}, различных наблюдаемых кодов ${distinctCodes(previousReports)}; неполных: " +
                sourceEvents.count { it is TruckCaptureEvent.Incomplete })
            details.addAll(claimEvidence.lines(sa))
            if (active.any { it.explicitNoCodes } && active.any { it.codes.isNotEmpty() })
                details.add("В записи DM1 есть как пустые ответы, так и ошибки. Текущее состояние не установлено.")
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
                        (TruckStandardReference.j1939Fmi(code.fmi)?.let { " ("+it+")" }?:"")+
                        " / повторов: "+(code.occurrence?.toString()?:"неизвестно")+" / "+hex(code.raw))
                    TruckSpnExtension.note(code.spn)?.let { details.add(it) }
                }
            }
        }
        }
        val outcome=when {
            incomplete>0 -> TruckReviewOutcome.PARTIAL
            unknown>0 -> TruckReviewOutcome.RECORDS
            complete>0 -> TruckReviewOutcome.EMPTY_OBSERVATION
            else -> TruckReviewOutcome.NO_OBSERVATION
        }
        return TruckReview(protocol,outcome,null,null,
            listOf("Кадров: "+lines.size+"; полных ответов: "+complete+"; неполных: "+incomplete+"; источников: "+bySource.size,
                "Исторические наблюдения по адресам, не подтверждение моделей ЭБУ и не перечень всех неисправностей.")+claimEvidence.globalLines()+details,
            unknown,normalized.joinToString("\n"),hints.toList(),events.toList())
    }
}
