package ru.traksos.minidiagnostic

// Actual local wire evidence only: an open RFCOMM channel is not an ECU reading.
// No device identifiers, raw payloads or free-form messages in this summary.
internal data class AutocomJournalRow(val startedAt:Long,val mode:String,val openedMs:Long?,
    val endedMs:Long?,val outcome:String?,val active:Boolean,val closeUnconfirmed:Boolean=false) {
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
    val activeSessions=rows.count{it.active}
    val interrupted=rows.count{!it.active&&it.endedMs==null}
    val unconfirmedCloses=rows.count{it.closeUnconfirmed}
    val failedAfterOpening=attempts.count{it.openedMs!=null&&it.outcome=="FAILED"}
    val medianConnectMs:Long?=attempts.mapNotNull{it.openedMs}.sorted().let{if(it.isEmpty())null else if(it.size%2==1)it[it.size/2] else it[it.size/2-1]+(it[it.size/2]-it[it.size/2-1])/2}
    fun csv():String=buildString{
        append("start_utc_ms,mode,connect_ms,connected_duration_ms,outcome,active,close_unconfirmed\n")
        rows.forEach{r->append(listOf(r.startedAt,r.mode,r.openedMs?:"",r.durationMs?:"",r.outcome?:"INCOMPLETE",r.active,r.closeUnconfirmed).joinToString(",")).append('\n')}
    }
    companion object{
        private val start=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=(link|identity|metadata|passive|j1939bench|j1939pilot|mp3snapshot|scaniaS6|knorrTebs|wabcoTebs|addressedblocked)")
        private val timed=Regex("([0-9]{1,19}) (EVENT|TX_ATTEMPT|RX|END) (.+)")
        private val opened=Regex("([0-9]{1,19}) EVENT SPP_CONNECTED")
        private val end=Regex("([0-9]{1,19}) END ([A-Z0-9_]{1,64})(?: (.*))?")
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
            var previous=-1L
            while(iterator.hasNext()){
                val line=iterator.next()
                if(line.length>16384)return null
                val event=timed.matchEntire(line)?:return null
                val time=event.groupValues[1].toLongOrNull()?:return null
                if(blocked && (event.groupValues[2]!="END" ||
                    !event.groupValues[3].startsWith("NOT_ATTEMPTED NO_CONFIRMED_ADDRESSED_PROFILE ")))return null
                if(time<previous)return null
                previous=time
                if(event.groupValues[2]=="END"&&!end.matches(line))return null
                val o=opened.matchEntire(line)
                if(o!=null){if(open!=null||finish!=null)return null;open=o.groupValues[1].toLongOrNull()?:return null}
                val e=end.matchEntire(line)
                if(e!=null){
                    if(finish!=null)return null
                    finish=e.groupValues[1].toLongOrNull()?:return null
                    outcome=e.groupValues[2]
                    // Machine-generated terminal prefix, never arbitrary free
                    // text matching. A journal-limit terminal can prepend its
                    // own fixed marker. Preserve older logs unchanged.
                    val reason=e.groupValues[3].removePrefix("JOURNAL_LIMIT ").substringBefore(' ')
                    closeUnconfirmed=outcome=="FAILED"&&reason=="SPP_CLOSE_UNCONFIRMED"
                    if(open!=null&&finish<open)return null
                    if(iterator.hasNext())return null
                }
            }
            return AutocomJournalRow(at,h.groupValues[2],open,finish,outcome,active&&finish==null,closeUnconfirmed)
        }
    }
}
