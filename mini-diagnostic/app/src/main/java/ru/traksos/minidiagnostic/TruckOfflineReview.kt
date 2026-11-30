package ru.traksos.minidiagnostic

import java.util.Locale

enum class TruckOfflineProtocol(val title:String) {
    DM1("J1939 DM1 — активные"), DM2("J1939 DM2 — сохранённые"),
    J1587("J1708/J1587 PID 194"), UDS("UDS — готовый ответ")
}
enum class TruckReviewOutcome { RECORDS, EMPTY_OBSERVATION, COUNT_ONLY, NEGATIVE, UNSUPPORTED, INVALID }
data class TruckReview(val protocol:TruckOfflineProtocol, val outcome:TruckReviewOutcome,
    val source:String?, val rawHex:String?, val details:List<String>, val unknownCount:Int=0)
object TruckOfflineReview {
    const val MAX_INPUT = 16384
    private fun hex(bytes:List<Int>)=bytes.joinToString("") { String.format(Locale.ROOT,"%02X",it) }
    fun decode(protocol:TruckOfflineProtocol, input:String, sourceText:String=""):TruckReview {
        fun invalid(reason:String,raw:String?=null,source:String?=null)=
            TruckReview(protocol,TruckReviewOutcome.INVALID,source,raw,listOf(reason))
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
        fun result(outcome:TruckReviewOutcome,source:String?,details:List<String>,unknown:Int=0)=
            TruckReview(protocol,outcome,source,raw,details,unknown)
        return when(protocol) {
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
                        " / "+hex(it.raw)
                }
                result(if(dm.explicitNoCodes) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    source,listOf("PGN "+pgn+"; лампы: "+hex(dm.lampBytes))+rows,dm.codes.size)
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
                            (if(it.active) "активная" else "неактивная")+" / повторов: "+
                            (it.occurrence?.toString()?:"неизвестно")+" / "+hex(it.raw)
                    },t.codes.size)
            }
            TruckOfflineProtocol.UDS -> when(val t=UdsDtcDecoder.decode(data)) {
                is UdsDtcResponse.Invalid -> invalid(t.reason,raw)
                is UdsDtcResponse.Negative -> result(TruckReviewOutcome.NEGATIVE,null,listOf("NRC "+hex(listOf(t.reason))))
                is UdsDtcResponse.Count -> result(TruckReviewOutcome.COUNT_ONLY,null,
                    listOf("Количество: "+t.count,"Формат: "+hex(listOf(t.formatIdentifier)),"Маска: "+hex(listOf(t.availabilityMask))))
                is UdsDtcResponse.Report -> result(
                    if(t.records.isEmpty()) TruckReviewOutcome.EMPTY_OBSERVATION else TruckReviewOutcome.RECORDS,
                    null,listOf("Маска: "+hex(listOf(t.availabilityMask)))+t.records.map {
                        it.code+" / "+when(it.classification) {
                            DtcStatus.ACTIVE -> "активная"
                            DtcStatus.STORED -> "сохранённая"
                            DtcStatus.UNKNOWN -> "статус неизвестен"
                        }+" / "+it.raw().rawHex
                    },t.records.size)
            }
        }
    }
}
