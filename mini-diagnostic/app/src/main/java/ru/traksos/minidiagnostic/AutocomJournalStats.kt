package ru.traksos.minidiagnostic

// Actual local wire evidence only: an open RFCOMM channel is not an ECU reading.
// No device identifiers, raw payloads or free-form messages in this summary.
internal data class AutocomJournalRow(val startedAt:Long,val mode:String,val openedMs:Long?,
    val endedMs:Long?,val outcome:String?,val active:Boolean,val closeUnconfirmed:Boolean=false,
    val capturedRxBytes:Long=0,val attemptedTxBytes:Long=0,val rxLimitReached:Boolean=false,val journalLimitReached:Boolean=false) {
    val incomplete:Boolean get()=!active&&endedMs==null
    val durationMs:Long? get()=if(!closeUnconfirmed&&openedMs!=null&&endedMs!=null&&endedMs>=openedMs)endedMs-openedMs else null
}
internal data class AutocomJournalStats(val rows:List<AutocomJournalRow>,val files:Int,val bytes:Long,val unreadable:Int){
    val attempts=rows.filter{it.mode=="link"}
    val connected=attempts.count{it.openedMs!=null}
    val failed=attempts.count{it.openedMs==null&&it.outcome=="FAILED"}
    val cancelled=attempts.count{it.openedMs==null&&it.outcome=="CANCELLED"}
    val other=attempts.size-connected-failed-cancelled
    val drops=attempts.count{it.openedMs!=null&&it.outcome in setOf("LINK_LOST","BLUETOOTH_UNAVAILABLE")}
    // Counts overlap with observed opening: an opened socket may later fail
    // or have no trustworthy terminal record. Do not equate opening with
    // completed diagnostics or a verified close.
    val rxLimited=rows.count{it.rxLimitReached}
    val notAttempted=rows.count{it.mode=="addressedblocked"&&it.outcome=="NOT_ATTEMPTED"}
    val activeSessions=rows.count{it.active}
    val interrupted=rows.count{it.incomplete}
    val journalLimited=rows.count{it.journalLimitReached}
    val unconfirmedCloses=rows.count{it.closeUnconfirmed}
    val noEcuData=rows.count{it.openedMs!=null && it.outcome=="SPP_NO_ECU_DATA" && it.mode!="link"}
    val failedAfterOpening=attempts.count{it.openedMs!=null&&it.outcome=="FAILED"}
    val medianConnectMs:Long?=attempts.mapNotNull{it.openedMs}.sorted().let{if(it.isEmpty())null else if(it.size%2==1)it[it.size/2] else it[it.size/2-1]+(it[it.size/2]-it[it.size/2-1])/2}
    fun csv():String=buildString{
        append("start_utc_ms,mode,connect_ms,connected_duration_ms,outcome,active,close_unconfirmed,captured_rx_bytes,attempted_tx_bytes,rx_capture_limit,incomplete,journal_limit\n")
        rows.forEach{r->append(listOf(r.startedAt,r.mode,r.openedMs?:"",r.durationMs?:"",r.outcome?:if(r.active)"ACTIVE" else "INCOMPLETE",r.active,r.closeUnconfirmed,r.capturedRxBytes,r.attemptedTxBytes,r.rxLimitReached,r.incomplete,r.journalLimitReached).joinToString(",")).append('\n')}
    }
    companion object{
        private val start=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=(link|identity|metadata|passive|j1939bench|j1939pilot|mp3snapshot|scaniaS6|knorrTebs|wabcoTebs|btBench|fieldRead|obdCan|addressedblocked)")
        private val timed=Regex("([0-9]{1,19}) (EVENT|TX_ATTEMPT|RX|END) (.+)")
        private val opened=Regex("([0-9]{1,19}) EVENT SPP_CONNECTED")
        private val end=Regex("([0-9]{1,19}) END ([A-Z0-9_]{1,64})(?: (.*))?")
        // Count only canonical writer-format bytes, never export their content.
        private fun byteCount(hex:String):Int? {
            if(hex.length !in 2..12287 || (hex.length+1)%3!=0)return null
            for(i in hex.indices){
                val ch=hex[i]
                if(i%3==2){if(ch!=' ')return null}
                else if(ch !in '0'..'9' && ch !in 'A'..'F')return null
            }
            return (hex.length+1)/3
        }
        private val eventCode=Regex("[A-Z0-9_]{1,64}")
        fun parse(lines:Sequence<String>,active:Boolean=false):AutocomJournalRow?{
            val iterator=lines.iterator()
            if(!iterator.hasNext())return null
            val h=start.matchEntire(iterator.next())?:return null
            val at=h.groupValues[1].toLongOrNull()?:return null
            val blocked=h.groupValues[2]=="addressedblocked"
            var open:Long?=null
            var finish:Long?=null
            var outcome:String?=null
            var closeUnconfirmed=false
            var journalLimit=false
            var previous=-1L
            var rxBytes=0L
            var txBytes=0L
            var rxLimit=false
            while(iterator.hasNext()){
                val line=iterator.next()
                if(line.length>16384)return null
                val event=timed.matchEntire(line)?:return null
                val time=event.groupValues[1].toLongOrNull()?:return null
                val kind=event.groupValues[2]
                val body=event.groupValues[3]
                // All blocked writers finish without transport (including
                // catalog, trailer and route-policy refusals). Never accept wire
                // events or count them as a successful connection.
                if(blocked && (kind!="END" ||
                    !body.startsWith("NOT_ATTEMPTED ") || body.removePrefix("NOT_ATTEMPTED ").isBlank()))return null
                if(time<previous)return null
                previous=time
                when(kind){
                    "EVENT" -> {
                        if(!eventCode.matches(body) &&
                            !(body.startsWith("J1939_SNAPSHOT_V1 ") && body.length>18 &&
                                body.none{it.isISOControl()}))return null
                        if(body=="RX_CAPTURE_LIMIT"){
                            if(rxLimit||rxBytes==0L)return null
                            rxLimit=true
                        }
                    }
                    "RX","TX_ATTEMPT" -> {
                        // Only the link owner requires a recorded SPP opening;
                        // diagnostic sessions may reuse an already held link.
                        if(h.groupValues[2]=="link"&&open==null)return null
                        val count=byteCount(body)?:return null
                        if(kind=="RX"){
                            if(rxLimit)return null
                            rxBytes+=count
                        }else txBytes+=count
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
                    if(outcome=="SPP_NO_ECU_DATA" && (open==null || h.groupValues[2]=="link"))return null
                    if(h.groupValues[2]=="link"&&outcome in setOf("SPP_CONNECTED","SPP_PASSIVE")&&open==null)return null
                    // Machine-generated terminal prefix, never arbitrary free
                    // text matching. A journal-limit terminal can prepend its
                    // own fixed marker. Preserve older logs unchanged.
                    val terminalDetail=e.groupValues[3]
                    journalLimit=outcome=="FAILED"&&terminalDetail.substringBefore(' ')=="JOURNAL_LIMIT"
                    val reason=terminalDetail.removePrefix("JOURNAL_LIMIT ").substringBefore(' ')
                    closeUnconfirmed=outcome=="FAILED"&&reason=="SPP_CLOSE_UNCONFIRMED"
                    if(open!=null&&finish<open)return null
                    if(iterator.hasNext())return null
                }
            }
            return AutocomJournalRow(at,h.groupValues[2],open,finish,outcome,active&&finish==null,closeUnconfirmed,rxBytes,txBytes,rxLimit,journalLimit)
        }
    }
}
