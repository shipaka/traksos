package ru.traksos.minidiagnostic

// Actual local wire evidence only: an open RFCOMM channel is not an ECU reading.
// No device identifiers, raw payloads or free-form messages in this summary.
internal data class AutocomJournalRow(val startedAt:Long,val mode:String,val openedMs:Long?,
    val endedMs:Long?,val outcome:String?,val active:Boolean,
    val capturedRxBytes:Long=0,val rxLimitReached:Boolean=false) {
    // Missing END after process death is not a cleanly completed journal.
    val incomplete:Boolean get()=endedMs==null&&!active
    val durationMs:Long? get()=if(openedMs!=null&&endedMs!=null&&endedMs>=openedMs)endedMs-openedMs else null
}
internal data class AutocomJournalStats(val rows:List<AutocomJournalRow>,val files:Int,val bytes:Long,val unreadable:Int){
    val attempts=rows.filter{it.mode=="link"}
    val connected=attempts.count{it.openedMs!=null}
    val failed=attempts.count{it.openedMs==null&&it.outcome=="FAILED"}
    val cancelled=attempts.count{it.openedMs==null&&it.outcome=="CANCELLED"}
    val other=attempts.size-connected-failed-cancelled
    val drops=attempts.count{it.openedMs!=null&&it.outcome in setOf("LINK_LOST","BLUETOOTH_UNAVAILABLE")}
    val incomplete=rows.count{it.incomplete}
    val activeSessions=rows.count{it.active}
    val rxLimited=rows.count{it.rxLimitReached}
    val medianConnectMs:Long?=attempts.mapNotNull{it.openedMs}.sorted().let{if(it.isEmpty())null else if(it.size%2==1)it[it.size/2] else it[it.size/2-1]+(it[it.size/2]-it[it.size/2-1])/2}
    fun csv():String=buildString{
        append("start_utc_ms,mode,connect_ms,connected_duration_ms,outcome,active,captured_rx_bytes,rx_capture_limit,incomplete\n")
        rows.forEach{r->append(listOf(r.startedAt,r.mode,r.openedMs?:"",r.durationMs?:"",r.outcome?:if(r.active)"ACTIVE" else "INCOMPLETE",r.active,r.capturedRxBytes,r.rxLimitReached,r.incomplete).joinToString(",")).append('\n')}
    }
    companion object{
        private val start=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=(link|identity|metadata|passive|j1939bench|j1939pilot)")
        private val timed=Regex("([0-9]{1,19}) (EVENT|TX_ATTEMPT|RX|END) (.+)")
        private val opened=Regex("([0-9]{1,19}) EVENT SPP_CONNECTED")
        private val end=Regex("([0-9]{1,19}) END ([A-Z0-9_]{1,64})(?: .*)?")
        private val eventCode=Regex("[A-Z0-9_]{1,64}")
        // Validate the exact writer format without a deeply recursive regex on 4096-byte rows.
        private fun byteCount(hex:String):Int? {
            if(hex.length !in 2..12287 || (hex.length+1)%3!=0)return null
            for(i in hex.indices){
                val ch=hex[i]
                if(i%3==2){if(ch!=' ')return null}
                else if(ch !in '0'..'9' && ch !in 'A'..'F')return null
            }
            return (hex.length+1)/3
        }
        fun parse(lines:Sequence<String>,active:Boolean=false):AutocomJournalRow?{
            val iterator=lines.iterator()
            if(!iterator.hasNext())return null
            val h=start.matchEntire(iterator.next())?:return null
            val at=h.groupValues[1].toLongOrNull()?:return null
            var open:Long?=null
            var finish:Long?=null
            var outcome:String?=null
            var previous=-1L
            var rxBytes=0L
            var rxLimit=false
            while(iterator.hasNext()){
                val line=iterator.next()
                if(line.length>16384)return null
                val event=timed.matchEntire(line)?:return null
                val time=event.groupValues[1].toLongOrNull()?:return null
                if(time<previous)return null
                previous=time
                val kind=event.groupValues[2]
                val body=event.groupValues[3]
                when(kind){
                    "EVENT" -> {
                        if(!eventCode.matches(body))return null
                        if(body=="RX_CAPTURE_LIMIT"){
                            if(open==null||rxLimit||rxBytes==0L)return null
                            rxLimit=true
                        }
                    }
                    "RX","TX_ATTEMPT" -> {
                        if(open==null)return null
                        val count=byteCount(body)?:return null
                        if(kind=="RX"){
                            if(rxLimit)return null
                            rxBytes+=count
                        }
                    }
                    "END" -> if(!end.matches(line))return null
                }
                val o=opened.matchEntire(line)
                if(o!=null){if(open!=null||finish!=null)return null;open=o.groupValues[1].toLongOrNull()?:return null}
                val e=end.matchEntire(line)
                if(e!=null){
                    if(finish!=null)return null
                    finish=e.groupValues[1].toLongOrNull()?:return null
                    outcome=e.groupValues[2]
                    if(outcome in setOf("SPP_CONNECTED","SPP_PASSIVE")&&open==null)return null
                    if(open!=null&&finish<open)return null
                    if(iterator.hasNext())return null
                }
            }
            return AutocomJournalRow(at,h.groupValues[2],open,finish,outcome,active&&finish==null,rxBytes,rxLimit)
        }
    }
}
