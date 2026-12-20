package ru.traksos.minidiagnostic

import java.util.Locale

// Offline Classical CAN normal addressing, response IDs explicitly supplied by user.
// Observed reciprocal address transactions are evidence only, not validation of ECU or bus authenticity.
object TruckIsoTpCapture {
    private data class AddressCoverage(var frames:Int=0,var reports:Int=0,var other:Int=0)
    private data class Pending(val length:Int,val data:ByteArray,var used:Int,var seq:Int,var last:Long)
    private fun id(s:String):Int? {
        if(!s.matches(Regex("([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})")))return null
        val n=s.toIntOrNull(16)?:return null
        return when {
            s.length==3 && n<=0x7FF -> n
            s.length==8 && n<=0x1FFFFFFF -> n or 0x20000000
            else -> null
        }
    }
    private fun label(id:Int)=if(id and 0x20000000!=0) String.format(Locale.ROOT,"%08X",id and 0x1FFFFFFF)
        else String.format(Locale.ROOT,"%03X",id)
    fun review(input:String,source:String):AutocomRecordedResult =
        inspect(input,source){ _,_ -> }

    internal fun inspect(input:String,source:String,onList:(String,Boolean)->Unit):AutocomRecordedResult {
        fun reject(reason:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(reason))
        if(input.length>TruckOfflineReview.MAX_INPUT || source.length>160)return reject("Слишком длинная запись")
        val ids=source.trim().split(Regex("[,\\s]+")).map { id(it)?:return reject("Укажите CAN ID ответов: 3 или 8 HEX-цифр") }
        if(ids.size !in 1..16 || ids.distinct().size!=ids.size)return reject("Нужно 1–16 различных CAN ID ответов")
        val lines=input.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        if(lines.size !in 1..512)return reject("Нужно 1–512 кадров")
        val observedIds=mutableMapOf<Int,Int>()
        val pending=mutableMapOf<Int,Pending>()
        val coverage=ids.associateWith{AddressCoverage()}
        val details=mutableListOf<String>()
        val correlation=UdsReadCorrelation(ids.toSet())
        val hints=linkedSetOf<MiniGapHint>()
        var previous=-1L
        var decoded=0
        var partial=0
        fun issue(key:Int,why:String){correlation.invalidate(key,previous);partial++;coverage.getValue(key).other++;details.add("CAN "+label(key)+" · "+why)}
        fun finish(key:Int,data:ByteArray) {
            val r=TruckOfflineReview.decode(TruckOfflineProtocol.UDS,data.joinToString("") { String.format(Locale.ROOT,"%02X",it.toInt() and 255) })
            details.add("CAN "+label(key)+" · UDS PDU · "+data.size+" байт")
            details.addAll(r.details)
            correlation.response(key,data,previous)?.let{details.add("CAN "+label(key)+" · "+it)}
            r.researchHints.forEach{if(hints.size<MiniDiagnosticHints.LIMIT)hints.add(it)}
            when(r.outcome) {
                TruckReviewOutcome.RECORDS,TruckReviewOutcome.EMPTY_OBSERVATION -> {
                    decoded++
                    coverage.getValue(key).reports++
                    onList(label(key),data[1].toInt()==0x42)
                }
                else -> {partial++;coverage.getValue(key).other++}
            }
        }
        for((i,line) in lines.withIndex()) {
            val t=line.split(Regex("\\s+"))
            fun invalid()=reject("Некорректная строка "+(i+1))
            if(t.size !in 3..10)return invalid()
            val now=t[0].takeIf { it.matches(Regex("[0-9]{1,15}")) }?.toLongOrNull()?:return invalid()
            if(now<previous)return invalid()
            previous=now
            val key=id(t[1])?:return invalid()
            val raw=t.drop(2)
            if(raw.any { !it.matches(Regex("[0-9A-Fa-f]{2}")) })return invalid()
            val b=raw.map { it.toInt(16) }
            val expired=pending.filterValues { now-it.last>=1000L }.keys.toList()
            expired.forEach { pending.remove(it);issue(it,"Тайм-аут сборки") }
            observedIds[key]=(observedIds[key]?:0)+1
            correlation.frame(key,b,now,pending.keys)
            val observed=coverage[key]?:continue
            observed.frames++
            val type=b[0] ushr 4
            if(type==0 || type==1) {
                if(pending.remove(key)!=null)issue(key,"Предыдущее сообщение прервано")
            }
            if(type==0 || type==1)correlation.beginResponse(key,now)
            when(type) {
                0 -> {
                    val n=b[0] and 15
                    if(n !in 1..7 || b.size<n+1)issue(key,"Некорректный одиночный кадр")
                    else finish(key,b.subList(1,n+1).map { it.toByte() }.toByteArray())
                }
                1 -> {
                    val n=if(b.size==8)((b[0] and 15) shl 8) or b[1] else 0
                    if(n !in 8..4095)issue(key,"Некорректный первый кадр")
                    else {
                        val data=ByteArray(n)
                        for(j in 2..7)data[j-2]=b[j].toByte()
                        pending[key]=Pending(n,data,6,1,now)
                    }
                }
                2 -> {
                    val p=pending[key]
                    if(p==null)issue(key,"Фрагмент без первого кадра")
                    else {
                        val n=minOf(7,p.length-p.used)
                        if((b[0] and 15)!=p.seq || b.size<n+1 || (n==7 && b.size!=8)) {
                            pending.remove(key)
                            issue(key,"Неверный номер или длина фрагмента")
                        } else {
                            for(j in 0 until n)p.data[p.used+j]=b[j+1].toByte()
                            p.used+=n;p.seq=(p.seq+1) and 15;p.last=now
                            if(p.used==p.length){pending.remove(key);finish(key,p.data)}
                        }
                    }
                }
                else -> {
                    pending.remove(key)
                    issue(key,"Неподдерживаемый тип кадра на адресе ответа")
                }
            }
        }
        pending.keys.forEach { issue(it,"Запись закончилась до полного ответа") }
        // Silence on one selected address is not evidence that its memory is empty.
        // If another address answered, mark the combined review incomplete.
        val missing=coverage.count{it.value.frames==0}
        val summary=coverage.map{(key,value)->
            "CAN "+label(key)+" · кадров: "+value.frames+"; списков DTC: "+value.reports+
                "; неполных/иных результатов: "+value.other+
                if(value.frames==0)" · выбранный адрес отсутствует в записи" else ""
        }
        // Count only frames with a separately observed swapped physical address shape.
        // Do not feed them into reassembly or change the outcome; same capture is not proof of same physical bus.
        val reciprocalHints=ids.mapNotNull { key ->
            val extended=key and 0x20000000!=0
            val raw=key and 0x1FFFFFFF
            if(!CdpCanAddressEvidence.physicalShape(raw,extended)) return@mapNotNull null
            val count=observedIds.entries.sumOf { (other,n) ->
                if(CdpCanAddressEvidence.swappedPair(raw,extended,other and 0x1FFFFFFF,other and 0x20000000!=0)) n else 0
            }
            "CAN "+label(key)+" · обратный адрес (кандидат): кадров "+count+
                "; совпадение адресов не доказывает транзакцию или ЭБУ."
        }
        return AutocomRecordedResult(when {
            partial>0 || (decoded>0 && missing>0) -> AutocomRecordedOutcome.PARTIAL
            decoded>0 -> AutocomRecordedOutcome.DECODED
            else -> AutocomRecordedOutcome.UNRECOGNIZED
        },listOf("Полных списков UDS: "+decoded+"; неполных/иных результатов: "+partial,
            "Сборка по CAN ID, не идентификация ЭБУ; Flow Control не проверен.",
            "Выбранных адресов: "+ids.size+"; без кадров: "+missing)+summary+reciprocalHints+details,hints.toList())
    }
}
