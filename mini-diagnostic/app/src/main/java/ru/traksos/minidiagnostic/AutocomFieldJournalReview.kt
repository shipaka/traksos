package ru.traksos.minidiagnostic

import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

// Local exported-journal review. No adapter access, transmission, upload or ECU claim.
internal object AutocomFieldJournalReview {
    data class Session(val mode:String, val observations:List<BenchMetaObservation>)
    enum class Rejection(val label:String) {
        INVALID_START("Некорректное начало"),
        DUPLICATE_SESSION("Повтор идентификатора сеанса"),
        MALFORMED_TEXT("Повреждённая строка журнала"),
        SESSION_LIMIT("Превышен размер одного сеанса"),
        INVALID_EVENT("Неизвестное событие"),
        OUT_OF_ORDER("Нарушена последовательность времени"),
        DUPLICATE_EVENT("Повтор события"),
        NO_LINK("Нет подтверждения соединения"),
        UNEXPECTED_REQUEST("Неожиданный запрос"),
        MISSING_TX_CONFIRMATION("Нет подтверждения отправки"),
        UNSOLICITED_RESPONSE("Ответ без ожидаемого запроса"),
        MALFORMED_RESPONSE("Некорректный ответ"),
        RESPONSE_TIMEOUT("Истекло время ожидания"),
        UNEXPECTED_REPLY("Неожиданный ответ"),
        CANCELLED("Сеанс отменён"),
        FAILED("Сеанс завершён с ошибкой"),
        INCOMPLETE("Неполный сеанс"),
        TRAILING_DATA("Данные после завершения")
    }
    // Ordinal in this import only: no UUID, payload, serial or original error text.
    data class RejectedSession(val ordinal:Int,val reason:Rejection)
    data class Report(val sessions:List<Session>, val rejected:Int, val skipped:Int, val limited:Boolean,
        val failures:List<RejectedSession> = emptyList())
    private const val MAX_FILE=AutocomLocalJournal.MAX_EXPORT_BYTES
    private const val MAX_LINE=16384
    private val boundary=Regex("--- SESSION ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.log ---")
    private val start=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=([a-zA-Z0-9]+)")
    // These modes are not metadata evidence. Never promote their frames to an identity/metadata result.
    private val skippedModes=setOf("link","passive","truck","j1939bench","j1939pilot","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs","btBench")
    private val timed=Regex("([0-9]{1,19}) (EVENT|TX_ATTEMPT|RX|END) (.*)")
    private val hex=Regex("[0-9A-F]{2}( [0-9A-F]{2})*")
    private class State {
        var mode:String?=null
        private var blockedHeader:String?=null
        var failure:Rejection?=null
        fun reject(reason:Rejection){if(failure==null)failure=reason}
        var connected=false
        var discoveryRecorded=false
        var ended=false
        var last=-1L
        var sentAt=0L
        var byteCount=0L
        var txOk=false
        var exchange:AutocomMetadataExchange?=null
        val observations=mutableListOf<BenchMetaObservation>()
        fun keys()=when(mode){
            "identity" -> listOf(BenchMetaKey.DEVICE,BenchMetaKey.FIRMWARE)
            "metadata" -> listOf(BenchMetaKey.DEVICE,BenchMetaKey.SERIAL,BenchMetaKey.FIRMWARE,BenchMetaKey.VOLTAGE)
            else -> emptyList()
        }
        fun accept(line:String){
            if(failure!=null) return
            if(line==AutocomLocalJournal.INCOMPLETE_EXPORT_ROW){reject(Rejection.INCOMPLETE);return}
            if(line.any{it.isISOControl()}){reject(Rejection.MALFORMED_TEXT);return}
            if(line.isBlank()){
                if(mode=="addressedblocked"&&!ended)reject(Rejection.INVALID_EVENT)
                return
            }
            if(ended){reject(Rejection.TRAILING_DATA);return}
            if(mode==null){
                val h=start.matchEntire(line)?:run{reject(Rejection.INVALID_START);return}
                if(h.groupValues[1].toLongOrNull()==null){reject(Rejection.INVALID_START);return}
                mode=h.groupValues[2]
                if(mode=="addressedblocked")blockedHeader=line
                else if(mode !in setOf("identity","metadata") && mode !in skippedModes)reject(Rejection.INVALID_START)
                return
            }
            if(mode=="addressedblocked"){
                // Only a valid no-wire terminal can be skipped. An injected
                // connected/TX/RX event or a torn/absent END is rejected.
                val head=blockedHeader
                if(head==null || MiniSelectedJournalContext.blocked(listOf(head,line))==null)
                    reject(Rejection.INVALID_EVENT)
                else ended=true
                return
            }
            if(mode in skippedModes)return
            val match=timed.matchEntire(line)?:run{reject(Rejection.INVALID_EVENT);return}
            val t=match.groupValues[1].toLongOrNull()?:run{reject(Rejection.INVALID_EVENT);return}
            if(t<last){reject(Rejection.OUT_OF_ORDER);return};last=t
            val body=match.groupValues[3]
            when(match.groupValues[2]){
                "EVENT" -> when(body){
                    "DISCOVERY_CANCELLED", "DISCOVERY_CANCEL_UNCONFIRMED", "DISCOVERY_CANCEL_PERMISSION_MISSING" -> {
                        if(discoveryRecorded)reject(Rejection.DUPLICATE_EVENT)
                        else if(connected || exchange!=null)reject(Rejection.INVALID_EVENT)
                        else discoveryRecorded=true
                    }
                    "SPP_CONNECTED" -> if(connected || exchange!=null)reject(Rejection.DUPLICATE_EVENT) else connected=true
                    "TX_OK" -> if(txOk)reject(Rejection.DUPLICATE_EVENT) else if(exchange==null)reject(Rejection.UNEXPECTED_REQUEST) else txOk=true
                    else -> reject(Rejection.INVALID_EVENT)
                }
                "TX_ATTEMPT" -> {
                    val key=keys().getOrNull(observations.size)
                    val expected=key?.command?.plus("\r")?.toByteArray(Charsets.US_ASCII)
                    val actual=decode(body)
                    if(!connected){reject(Rejection.NO_LINK);return}
                    if(exchange!=null || expected==null || actual==null || !expected.contentEquals(actual)){
                        reject(Rejection.UNEXPECTED_REQUEST);return
                    }
                    sentAt=t;txOk=false
                    exchange=AutocomMetadataExchange(AutocomMetadataDriver.TIMEOUT_MS).also{it.begin(key!!,t)}
                }
                "RX" -> {
                    val e=exchange
                    val bytes=decode(body)
                    if(!connected){reject(Rejection.NO_LINK);return}
                    if(e==null){reject(Rejection.UNSOLICITED_RESPONSE);return}
                    if(!txOk){reject(Rejection.MISSING_TX_CONFIRMATION);return}
                    if(bytes==null){reject(Rejection.MALFORMED_RESPONSE);return}
                    if(t-sentAt>=AutocomMetadataDriver.TIMEOUT_MS){reject(Rejection.RESPONSE_TIMEOUT);return}
                    e.feed(bytes,t)
                    val snap=e.snapshot()
                    when(snap.state){
                        ExchangeState.WAITING -> Unit
                        ExchangeState.COMPLETE -> {
                            val o=snap.observation?:run{reject(Rejection.UNEXPECTED_REPLY);return}
                            observations.add(o);exchange=null;txOk=false
                        }
                        else -> reject(when(snap.failure){
                            ExchangeFailure.TIMEOUT -> Rejection.RESPONSE_TIMEOUT
                            ExchangeFailure.MALFORMED,ExchangeFailure.EXTRA_DATA -> Rejection.MALFORMED_RESPONSE
                            else -> Rejection.UNEXPECTED_REPLY
                        })
                    }
                }
                "END" -> {
                    ended=true
                    when(body.substringBefore(' ')){
                        "CANCELLED" -> reject(Rejection.CANCELLED)
                        "FAILED" -> reject(Rejection.FAILED)
                        "SPP_CONNECTED" -> when {
                            !connected -> reject(Rejection.NO_LINK)
                            exchange!=null && !txOk -> reject(Rejection.MISSING_TX_CONFIRMATION)
                            exchange!=null && t-sentAt>=AutocomMetadataDriver.TIMEOUT_MS -> reject(Rejection.RESPONSE_TIMEOUT)
                            exchange!=null || observations.size!=keys().size -> reject(Rejection.INCOMPLETE)
                        }
                        else -> reject(Rejection.INVALID_EVENT)
                    }
                }
            }
        }
        private fun decode(s:String):ByteArray? {
            if(s.length>194 || !hex.matches(s))return null
            return s.split(' ').map{it.toInt(16).toByte()}.toByteArray()
        }
    }
    fun review(input:InputStream):Report {
        val sessions=linkedMapOf<Int,Session>()
        val failures=linkedMapOf<Int,Rejection>()
        val skipped=mutableSetOf<Int>()
        val ids=mutableMapOf<String,Int>()
        var count=0;var total=0;var limited=false
        var header=false;var state:State?=null
        fun finish(){
            val s=state?:return
            if(s.failure==null && (s.mode in skippedModes || (s.mode=="addressedblocked"&&s.ended)))skipped.add(count)
            else if(s.failure!=null || !s.ended || s.mode==null)failures[count]=s.failure?:Rejection.INCOMPLETE
            else sessions[count]=Session(s.mode!!,s.observations.toList())
            state=null
        }
        fun line(text:String,bytes:Int){
            if(!header){header=text=="TRAKSOS AUTOCOM JOURNAL v1";if(!header)limited=true;return}
            val marker=boundary.matchEntire(text)
            if(marker!=null){
                finish()
                if(++count>AutocomLocalJournal.MAX_SESSIONS){limited=true;return}
                state=State()
                val first=ids.putIfAbsent(marker.groupValues[1],count)
                if(first!=null){
                    // A repeated UUID is ambiguous even if one of its copies looks complete.
                    // Exclude both; never inflate successful or skipped session counts.
                    sessions.remove(first)
                    skipped.remove(first)
                    failures[first]=Rejection.DUPLICATE_SESSION
                    state?.reject(Rejection.DUPLICATE_SESSION)
                }
                return
            }
            if(text.startsWith("--- SESSION ")){limited=true;return}
            val s=state
            if(s==null){
                if(text.isNotBlank() && text!="Raw adapter observations; not verified ECU diagnostics.")limited=true
            } else {
                // Allow the exporter's final blank separator (LF or CRLF),
                // but still bound all bytes, including internal blank lines.
                s.byteCount+=bytes
                if(s.byteCount>AutocomLocalJournal.MAX_BYTES+2L)s.reject(Rejection.SESSION_LIMIT)
                s.accept(text)
            }
        }
        val b=input.buffered()
        val row=java.io.ByteArrayOutputStream()
        val decoder=Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        while(!limited){
            val n=b.read()
            if(n<0){
                // LocalJournal commits complete newline-terminated rows. A torn final row
                // (even a plausible END) is not evidence of a completed transaction.
                if(row.size()>0){
                    if(state==null)limited=true else state?.reject(Rejection.INCOMPLETE)
                }
                break
            }
            if(++total>MAX_FILE){limited=true;break}
            if(n==10){
                val text=try{decoder.decode(ByteBuffer.wrap(row.toByteArray())).toString().removeSuffix("\r")}
                    catch(_:java.nio.charset.CharacterCodingException){null}
                if(text==null){
                    if(state==null)limited=true else state?.reject(Rejection.MALFORMED_TEXT)
                }else line(text,row.size()+1)
                row.reset()
            }else if(row.size()>=MAX_LINE){limited=true;break}
            else row.write(n)
        }
        if(limited)return Report(emptyList(),failures.size,skipped.size,true)
        finish()
        return Report(sessions.values.toList(),failures.size,skipped.size,!header,
            failures.toSortedMap().map{RejectedSession(it.key,it.value)})
    }
}
