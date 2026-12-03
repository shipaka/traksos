package ru.traksos.minidiagnostic

import java.io.InputStream

// Local exported-journal review. No adapter access, transmission, upload or ECU claim.
internal object AutocomFieldJournalReview {
    data class Session(val mode:String, val observations:List<BenchMetaObservation>)
    data class Report(val sessions:List<Session>, val rejected:Int, val skipped:Int, val limited:Boolean)
    private const val MAX_FILE=14*1024*1024
    private const val MAX_LINE=16384
    private val boundary=Regex("--- SESSION [0-9a-f-]{36}\\.log ---")
    private val start=Regex("START UTC_EPOCH_MS=[0-9]{1,19} MODE=([a-z]+)")
    private val timed=Regex("([0-9]{1,18}) (EVENT|TX_ATTEMPT|RX|END) (.*)")
    private val hex=Regex("[0-9A-F]{2}( [0-9A-F]{2})*")
    private class State {
        var mode:String?=null
        var bad=false
        var connected=false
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
            if(bad || line.isBlank()) return
            if(ended){bad=true;return}
            if(mode==null){
                mode=start.matchEntire(line)?.groupValues?.get(1)
                if(mode !in setOf("identity","metadata","link","passive"))bad=true
                return
            }
            if(mode=="link" || mode=="passive")return
            val match=timed.matchEntire(line)?:run{bad=true;return}
            val t=match.groupValues[1].toLongOrNull()?:run{bad=true;return}
            if(t<last){bad=true;return};last=t
            val body=match.groupValues[3]
            when(match.groupValues[2]){
                "EVENT" -> when(body){
                    "SPP_CONNECTED" -> if(connected || exchange!=null)bad=true else connected=true
                    "TX_OK" -> if(exchange==null || txOk)bad=true else txOk=true
                    else -> bad=true
                }
                "TX_ATTEMPT" -> {
                    val key=keys().getOrNull(observations.size)
                    val expected=key?.command?.plus("\r")?.toByteArray(Charsets.US_ASCII)
                    val actual=decode(body)
                    if(!connected || exchange!=null || expected==null || actual==null || !expected.contentEquals(actual)){
                        bad=true;return
                    }
                    sentAt=t;txOk=false
                    exchange=AutocomMetadataExchange(AutocomMetadataDriver.TIMEOUT_MS).also{it.begin(key!!,t)}
                }
                "RX" -> {
                    val e=exchange
                    val bytes=decode(body)
                    if(!connected || !txOk || e==null || bytes==null || t-sentAt>=AutocomMetadataDriver.TIMEOUT_MS){
                        bad=true;return
                    }
                    e.feed(bytes,t)
                    val snap=e.snapshot()
                    when(snap.state){
                        ExchangeState.WAITING -> Unit
                        ExchangeState.COMPLETE -> {
                            val o=snap.observation?:run{bad=true;return}
                            observations.add(o);exchange=null;txOk=false
                        }
                        else -> bad=true
                    }
                }
                "END" -> {
                    ended=true
                    if(body.substringBefore(' ')!="SPP_CONNECTED" || !connected ||
                        exchange!=null || observations.size!=keys().size)bad=true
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
        var rejected=0;var skipped=0;var count=0;var total=0;var limited=false
        var header=false;var state:State?=null
        fun finish(){
            val s=state?:return
            if(!s.bad && s.mode in setOf("link","passive"))skipped++
            else if(s.bad || !s.ended || s.mode==null)rejected++
            else sessions.add(Session(s.mode!!,s.observations.toList()))
            state=null
        }
        fun line(text:String){
            if(!header){header=text=="TRAKSOS AUTOCOM JOURNAL v1";if(!header)limited=true;return}
            if(boundary.matches(text)){
                finish()
                if(++count>50){limited=true;return}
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
        if(limited)return Report(emptyList(),rejected,skipped,true)
        finish()
        return Report(sessions,rejected,skipped,!header)
    }
}
