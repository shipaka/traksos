package ru.traksos.minidiagnostic

import java.io.InputStream

// Local exported-journal review. No adapter access, transmission, upload or ECU claim.
internal object AutocomFieldJournalReview {
    data class Session(val mode:String, val observations:List<BenchMetaObservation>)
    enum class Rejection(val label:String) {
        INVALID_START("Некорректное начало"),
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
    private val boundary=Regex("--- SESSION [0-9a-f-]{36}\\.log ---")
    private val start=Regex("START UTC_EPOCH_MS=[0-9]{1,19} MODE=([a-z0-9]+)")
    // These modes are not metadata evidence. Never promote their frames to an identity/metadata result.
    private val skippedModes=setOf("link","passive","truck","j1939bench","j1939pilot")
    private val timed=Regex("([0-9]{1,18}) (EVENT|TX_ATTEMPT|RX|END) (.*)")
    private val hex=Regex("[0-9A-F]{2}( [0-9A-F]{2})*")
    private class State {
        var mode:String?=null
        var failure:Rejection?=null
        fun reject(reason:Rejection){if(failure==null)failure=reason}
        var connected=false
        var discoveryRecorded=false
        var ended=false
        var last=-1L
        var sentAt=0L
        var txOk=false
        var exchange:AutocomMetadataExchange?=null
        val observations=mutableListOf<BenchMetaObservation>()
        fun keys()=when(mode){
            "identity" -> listOf(BenchMetaKey.DEVICE,BenchMetaKey.FIRMWARE)
            "metadata" -> listOf(BenchMetaKey.DEVICE,BenchMetaKey.SERIAL,BenchMetaKey.FIRMWARE,BenchMetaKey.VOLTAGE)
            else -> emptyList()
        }
        fun accept(line:String){
            if(failure!=null || line.isBlank()) return
            if(ended){reject(Rejection.TRAILING_DATA);return}
            if(mode==null){
                mode=start.matchEntire(line)?.groupValues?.get(1)
                if(mode !in setOf("identity","metadata") && mode !in skippedModes)reject(Rejection.INVALID_START)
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
        val sessions=mutableListOf<Session>()
        val failures=mutableListOf<RejectedSession>()
        var skipped=0;var count=0;var total=0;var limited=false
        var header=false;var state:State?=null
        fun finish(){
            val s=state?:return
            if(s.failure==null && s.mode in skippedModes)skipped++
            else if(s.failure!=null || !s.ended || s.mode==null)failures.add(RejectedSession(count,s.failure?:Rejection.INCOMPLETE))
            else sessions.add(Session(s.mode!!,s.observations.toList()))
            state=null
        }
        fun line(text:String){
            if(!header){header=text=="TRAKSOS AUTOCOM JOURNAL v1";if(!header)limited=true;return}
            if(boundary.matches(text)){
                finish()
                if(++count>AutocomLocalJournal.MAX_SESSIONS){limited=true;return}
                state=State();return
            }
            if(state==null){
                if(text.isNotBlank() && text!="Raw adapter observations; not verified ECU diagnostics.")limited=true
            } else state?.accept(text)
        }
        val b=input.buffered()
        val row=java.io.ByteArrayOutputStream()
        while(!limited){
            val n=b.read()
            if(n<0){if(row.size()>0)line(row.toString("UTF-8").removeSuffix("\r"));break}
            if(++total>MAX_FILE){limited=true;break}
            if(n==10){line(row.toString("UTF-8").removeSuffix("\r"));row.reset()}
            else if(row.size()>=MAX_LINE){limited=true;break}
            else row.write(n)
        }
        if(limited)return Report(emptyList(),failures.size,skipped,true)
        finish()
        return Report(sessions,failures.size,skipped,!header,failures.toList())
    }
}
