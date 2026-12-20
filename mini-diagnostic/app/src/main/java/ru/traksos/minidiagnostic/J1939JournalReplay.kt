package ru.traksos.minidiagnostic

/**
 * Offline replay of one local SPP journal. No port, commands or retries. Raw
 * observations are scoped by the recorded route and exact handshake. A
 * following permitted TX after the quiet interval corroborates acceptance;
 * raw data at a torn/failed tail alone is not a confirmed read.
 */
internal object J1939JournalReplay {
    data class Fault(val route:CdpJ1939Route,val read:CdpEmissionRead,
        val reply:CdpJ1939Reply?,val continued:Boolean)
    data class Parameter(val route:CdpJ1939Route,val pgn:Int,val source:Int,val bytes:ByteArray)
    data class Report(val faults:List<Fault>,val parameters:List<Parameter>,val incomplete:Boolean)
    private val header=Regex("START UTC_EPOCH_MS=([0-9]{1,19}) MODE=j1939pilot")
    private val event=Regex("[A-Z0-9_]{1,64}")
    private val pgns=(CdpJ1939ParameterRead.entries.map{it.pgn}+ExtraSnapshot.entries.flatMap{it.keys}).toSet()
    private val request=Regex("\\*608V00_([0-9A-F]{2})_([0-9A-F]{2})")
    private val dm1=CdpJ1939Envelope.request(CdpEmissionRead.DM1)
    private val dm2=CdpJ1939Envelope.request(CdpEmissionRead.DM2)
    private val close=CdpJ1939Envelope.RESET_OR_CLOSE

    private class Exchange(val command:String,val at:Long) {
        var sent=false
        var lastRx:Long?=null
        private var size=0
        private val collector=CdpJ1939RawReply()
        fun receive(chunk:ByteArray,time:Long) {
            size+=chunk.size
            lastRx=time
            if(size<=16386)collector.feed(chunk)
        }
        fun logical():String? {
            val timeout=if(command==close || command in setOf("*20A","*201"))2200L else 10000L
            val end=lastRx?:return null
            return if(!sent || size>16386 || end-at>=timeout)null
                else collector.logical()?.let{CdpJ1939WireNumbers.forCommand(command,it)}
        }
        fun quietBefore(next:Long?):Boolean =
            next!=null && lastRx?.let{next-it>=100}==true
    }

    private class Trace(val route:CdpJ1939Route) {
        val exchanges=mutableListOf<Exchange>()
        var boundary:Long?=null
    }

    private fun bytes(raw:String):ByteArray? {
        if(raw.length !in 2..12287 || raw.length%3!=2)return null
        val parts=raw.split(' ')
        if(parts.size>4096 || parts.any{it.length!=2 || it.any{c->c !in "0123456789ABCDEFabcdef"}})return null
        return ByteArray(parts.size){parts[it].toInt(16).toByte()}
    }
    private fun command(raw:String):String? {
        val b=bytes(raw)?:return null
        if(b.size !in 3..128 || b.last()!=13.toByte() || b.first()!=42.toByte() ||
            b.dropLast(1).any{(it.toInt() and 255) !in 32..126})return null
        return b.toString(Charsets.US_ASCII).removeSuffix("\r")
    }
    private fun parameter(command:String?):Int? {
        val m=command?.let{request.matchEntire(it)}?:return null
        return (m.groupValues[1]+m.groupValues[2]).toInt(16).takeIf{it in pgns}
    }

    fun read(log:String):Report {
        val faults=mutableListOf<Fault>()
        val parameters=mutableListOf<Parameter>()
        if(log.length>AutocomLocalJournal.MAX_BYTES)return Report(faults,parameters,true)
        // Do not turn a torn last record into a valid line.
        val text=if(log.endsWith('\n'))log else log.substringBeforeLast('\n',"")
        val lines=text.lineSequence().iterator()
        if(!lines.hasNext() || header.matchEntire(lines.next())?.groupValues?.get(1)?.toLongOrNull()==null)
            return Report(faults,parameters,true)
        val traces=mutableListOf<Trace>()
        var connected=false
        var stored=false
        var params=false
        var ended=false
        var completeEnd=false
        var bad=false
        var last=-1L
        var count=0
        while(lines.hasNext()){
            val line=lines.next()
            if(line.isEmpty()&&!lines.hasNext())break
            if(ended){bad=true;break}
            val p=line.split(' ',limit=3)
            val ms=p.firstOrNull()?.toLongOrNull()
            if(p.size!=3 || ms==null || ms<last || ms<0 || line.any{it.isISOControl()}){
                bad=true;break
            }
            last=ms
            val value=p[2]
            val trace=traces.lastOrNull()
            val exchange=trace?.exchanges?.lastOrNull()
            when(p[1]){
                "EVENT" -> when {
                    value=="SPP_CONNECTED" -> {
                        if(connected || traces.isNotEmpty()){bad=true;break}
                        connected=true
                    }
                    value=="J1939_DM2_OPT_IN" -> {
                        if(!connected || traces.isNotEmpty() || stored){bad=true;break}
                        stored=true
                    }
                    value=="J1939_PARAMETER_SNAPSHOT_OPT_IN" -> {
                        if(!connected || traces.isNotEmpty() || params){bad=true;break}
                        params=true
                    }
                    value.startsWith("J1939_ROUTE_") -> {
                        val route=CdpJ1939Route.entries.singleOrNull{"J1939_ROUTE_"+it.name==value}
                        if(!connected || route==null || traces.any{it.route==route}){bad=true;break}
                        trace?.boundary=ms
                        traces.add(Trace(route))
                    }
                    value=="TX_OK" -> {
                        if(exchange==null || exchange.sent){bad=true;break}
                        exchange.sent=true
                    }
                    // Snapshot rows are derived, not replay evidence.
                    event.matches(value) || value.startsWith("J1939_SNAPSHOT_V1 ") -> Unit
                    else -> {bad=true;break}
                }
                "TX_ATTEMPT" -> {
                    val cmd=command(value)
                    if(!connected || trace==null || cmd==null || ++count>256 || exchange?.sent==false){bad=true;break}
                    trace.exchanges.add(Exchange(cmd,ms))
                }
                "RX" -> {
                    val chunk=bytes(value)
                    if(exchange==null || !exchange.sent || chunk==null){bad=true;break}
                    exchange.receive(chunk,ms)
                }
                "END" -> {
                    if(!event.matches(value.substringBefore(' '))){bad=true;break}
                    ended=true
                    completeEnd=value.substringBefore(' ')=="SPP_CONNECTED"
                    trace?.boundary=ms
                }
                else -> {bad=true;break}
            }
        }
        var allClosed=true
        for(trace in traces){
            // A second route is only interpretable if the previous route's
            // exact close and its preceding diagnostic sequence allow advance.
            if(!allClosed)break
            allClosed=review(trace,stored,params,faults,parameters)
        }
        return Report(faults.toList(),parameters.toList(),bad||!ended||!completeEnd||!allClosed||traces.isEmpty())
    }

    /** Display old raw recordings without pretending that RX alone was
     * accepted, or that an empty raw payload is a successful vehicle scan. */
    fun faultRows(report:Report):List<String> = buildList {
        add(if(report.incomplete) "Архив DTC · сеанс неполный или завершение не подтверждено"
            else "Архив DTC · последовательность обмена восстановлена")
        if(report.faults.isEmpty())add("Нет подтверждённой цепочки чтения DM1/DM2")
        for(fault in report.faults) {
            val head="J1939 · "+fault.route.label+" · "+fault.read.name
            val confidence=if(fault.continued) "последующая допустимая попытка записана"
                else "только исходный RX; приём не подтверждён"
            when(val reply=fault.reply){
                null -> add("$head · полный ответ не записан")
                CdpJ1939Reply.NoData -> add("$head · $confidence · нет данных, не ноль ошибок")
                CdpJ1939Reply.Invalid -> add("$head · $confidence · неоднозначный или неверный ответ")
                CdpJ1939Reply.AdapterError -> add("$head · $confidence · отказ адаптера")
                is CdpJ1939Reply.Data -> {
                    add("$head · $confidence · источников ${reply.ecus.size} · сегментов без данных ${reply.noDataSegments}")
                    for(ecu in reply.ecus) add(buildString{
                        append("$head · SA ${ecu.source.toString(16).uppercase().padStart(2,'0')}")
                        append(" · распознано записей ${ecu.codes.size} · неразобранных ${ecu.unresolvedRecords}")
                        if(ecu.codes.isEmpty())append("\nКоды не распознаны; отсутствие ошибок автомобиля не подтверждено.")
                        for(code in ecu.codes.take(24))append("\nSPN ${code.spn} · FMI ${code.fmi} · OC ${code.occurrences?:"?"} (кандидат)")
                        if(ecu.codes.size>24)append("\nПоказано 24 из ${ecu.codes.size}; остальные в RX.")
                    })
                }
            }
        }
        add("Источник и путь взяты из записи; модель ЭБУ и физическое подключение не подтверждены.")
    }

    private fun review(trace:Trace,stored:Boolean,params:Boolean,
        faults:MutableList<Fault>,parameters:MutableList<Parameter>):Boolean {
        val q=trace.exchanges
        fun next(i:Int)=q.getOrNull(i+1)
        fun good(i:Int,cmd:String,reply:String,successor:String):Boolean {
            val e=q.getOrNull(i)?:return false
            val n=next(i)?:return false
            return e.command==cmd && e.logical()==reply && n.command==successor && e.quietBefore(n.at)
        }
        if(!good(0,"*20A","CDP+","*201"))return false
        if(!listOf("3200","3201").any{good(1,"*201",it,close)})return false
        if(!good(2,close,"1",trace.route.initCommand))return false
        val init=q.getOrNull(3)?:return false
        if(init.command!=trace.route.initCommand)return false
        val afterInit=next(3)?:return false
        if(!init.quietBefore(afterInit.at))return false
        fun closed(index:Int):Boolean {
            val e=q.getOrNull(index)?:return false
            return index==q.lastIndex && e.command==close && e.logical()=="1" && e.quietBefore(trace.boundary)
        }
        if(init.logical()=="!")return closed(4)
        if(init.logical()!="2" || afterInit.command!=dm1)return false

        var i=4
        var sources=emptySet<Int>()
        var failed=false
        fun readFault(read:CdpEmissionRead,expected:String):Boolean {
            val e=q.getOrNull(i)?:return false
            if(e.command!=expected)return false
            val reply=e.logical()?.let{CdpJ1939Envelope.parseLogical(it)}
            val n=next(i)
            val data=reply is CdpJ1939Reply.Data
            val validRead=reply==CdpJ1939Reply.NoData||data
            val canParam=params && (if(read==CdpEmissionRead.DM1)data&&!stored else sources.isNotEmpty()&&validRead)
            val permitted=n?.command==close ||
                (read==CdpEmissionRead.DM1 && stored && data && n?.command==dm2) ||
                (canParam && parameter(n?.command)!=null)
            val continued=reply!=null && permitted && e.quietBefore(n?.at)
            faults.add(Fault(trace.route,read,reply,continued))
            if(!continued)return false
            if(read==CdpEmissionRead.DM1 && data)sources=(reply as CdpJ1939Reply.Data).ecus.map{it.source}.toSet()
            failed=!validRead
            i++
            return true
        }
        if(!readFault(CdpEmissionRead.DM1,dm1))return false
        if(q.getOrNull(i)?.command==dm2){
            if(!stored || failed || sources.isEmpty() || !readFault(CdpEmissionRead.DM2,dm2))return false
        }else if(stored && sources.isNotEmpty() && q.getOrNull(i)?.command!=close)return false
        // Only parameters whose source has appeared in this route's DM1.
        while(q.getOrNull(i)?.command!=close){
            if(failed || !params || sources.isEmpty())return false
            val e=q.getOrNull(i)?:return false
            val pgn=parameter(e.command)?:return false
            val raw=e.logical()?:return false
            val n=next(i)?:return false
            if(!e.quietBefore(n.at) || (n.command!=close && parameter(n.command)==null))return false
            val replies=ArchiveSignals.segments(raw)
            val noData=raw.split('&').all{it.trim()=="#"}
            if(replies.isEmpty() && !noData)return false
            for((sa,data) in replies)if(sa in sources)
                parameters.add(Parameter(trace.route,pgn,sa,data))
            i++
        }
        return !failed && closed(i)
    }
}
