package ru.traksos.minidiagnostic

/** One observed opening only. No fallback to a different connector or protocol. */
internal object CdpFieldRead {
    fun supports(p:CdpBtBenchProfile)=MiniConnectionCatalog.route(p).field
    fun entry(p:CdpBtBenchProfile)=MiniConnectionCatalog.route(p).primary
    const val pairEvent="FIELD_FH4_ENGINE_EBS"
    fun events(p:CdpBtBenchProfile,pair:Boolean=false):List<String>{
        require(entry(p))
        require(!pair || p==CdpBtBenchProfile.VOLVO_FH4_ENGINE)
        return listOf("FIELD_CABLE_POWER_CONFIRMED","FIELD_PROFILE_"+p.name)+if(pair)listOf(pairEvent) else emptyList()
    }
    fun valid(p:CdpBtBenchProfile,events:List<String>) =
        events==listOf("BT_BENCH_ISOLATED_CONFIRMED","BT_BENCH_PROFILE_"+p.name) ||
            (entry(p) && events==this.events(p)) || (p==CdpBtBenchProfile.VOLVO_FH4_ENGINE && events==this.events(p,true))

    fun identity(p:CdpBtBenchProfile,reply:String):String? {
        if(!supports(p))return null
        val prefix=MiniConnectionCatalog.route(p).diagnostic.positive ?: return null
        if(!reply.startsWith(prefix))return null
        val parts=reply.removePrefix(prefix).split(' ')
        if(parts.size !in 1..1024)return null
        val bytes=parts.map { word ->
            val n=word.toIntOrNull() ?: return null
            if(n !in 0..255 || word!=n.toString())return null
            n
        }
        if(bytes.all{it==0 || it==255 || it==32})return null
        return bytes.joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
    }
    fun paired(progress:(String)->Unit,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        return pair(progress) { p->run(p,true,ask,event) }
    }
    internal fun pair(progress:(String)->Unit={},read:(CdpBtBenchProfile)->MiniBenchResult):MiniBenchResult {
        val first=read(CdpBtBenchProfile.VOLVO_FH4_ENGINE)
        val head="Двигатель · "+first.message
        if(first.outcome !in setOf(MiniBenchOutcome.SPP_CONNECTED,MiniBenchOutcome.SPP_NO_ECU_DATA) || first.transportIssue)
            return first.copy(message=head+"\nEBS не запрашивался.")
        progress(head+"\nПроверяем EBS…")
        val second=read(CdpBtBenchProfile.VOLVO_FH4_EBS)
        val result=if(second.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA)first.outcome else second.outcome
        return second.copy(outcome=result,message=head+"\nEBS · "+second.message,blocks=first.blocks+second.blocks)
    }
    fun run(p:CdpBtBenchProfile,confirmed:Boolean,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        require(confirmed && entry(p))
        fun failed(note:String)=MiniBenchResult(MiniBenchOutcome.FAILED,note+" Ошибки не прочитаны.")
        return try {
            if(CdpPreparation.run({cmd->ask(cmd,5000L)},ScaniaS6.AdapterIdentity())!="READY")
                return failed("Адаптер не готов.")
            attempt(p,ask,event)
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            failed("Обмен прерван. Проверьте связь с адаптером.")
        }
    }
    // Experimental S-series read. Only an observed 5A 80 reply can reach this path.
    private fun readList(p:CdpBtBenchProfile,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        val route=MiniConnectionCatalog.route(p)
        val protocol=route.diagnostic
        val listCommand=requireNotNull(protocol.list)
        require(protocol.statusChecks in 1..2)
        var records:List<String>?=null
        var closed=false
        var requested=false
        try {
            val status=Regex("[*]1 [0-9]{4}")
            val ready=(1..protocol.statusChecks).all{status.matches(ask("*203",5000L))}
            if(ready){
                event("FIELD_SCANIA_LIST_REQUEST")
                requested=true
                records=MiniScaniaRead.records(ask(listCommand,5000L))
                event(if(records==null)"FIELD_LIST_UNRECOGNIZED" else "FIELD_LIST_RECEIVED")
            }
            closed=ask(route.adapter.closing,5000L)=="*1" && KnorrRead.idle{cmd->ask(cmd,5000L)}
            if(closed)event("FIELD_CLOSE_OK")
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
        }
        val codes=records
        val complete=closed && codes!=null
        val note=when{
            !requested -> "Канал не подтвердил готовность. Ошибки не запрашивались."
            codes==null -> "Список ошибок не получен или формат ответа отличается."
            codes.isEmpty() && !closed -> "Пустой список не подтверждён."
            codes.isEmpty() -> "Блок вернул пустой список."
            else -> "Записей в формате Scania · "+codes.size+"\n"+codes.joinToString("\n")
        }
        return MiniBenchResult(if(complete)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            "Пробное чтение Scania S · идентификация получена. "+note+
                if(closed)"" else "\nЗавершение обмена не подтверждено.",
            blocks=listOf(MiniFaultOrigins.scaniaS(MiniScanBlock(p.name,p.title,codes.orEmpty(),complete,responded=true),p)))
    }
    internal fun attempt(p:CdpBtBenchProfile,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
            require(supports(p))
            event("FIELD_OPEN_"+p.name)
            val route=MiniConnectionCatalog.route(p)
            event("FIELD_READER_"+route.reader.name)
            event("FIELD_SOCKET_"+route.socket.name)
            MiniProfileIndex.event(p.make,route.adapter.opening)?.let{event(it)}
            var reply=ask(route.adapter.opening,route.adapter.timeout)
            val next=route.diagnostic.next
            val opened=reply=="*256"
            if(opened && next!=null){
                check(next=="*606T" || next=="*608_1A_80")
                event("FIELD_SETUP_ACK")
                reply=ask(next,if(next=="*606T")35000L else 5000L)
            }
            val id=if(next==null || opened)identity(p,reply) else null
            val state=if(reply.isEmpty() && opened && next=="*606T")CdpReadObservation.NO_FRAME
                else CdpReadObservation.exact(reply)
            val isVolvo=p==CdpBtBenchProfile.VOLVO_FH4_ENGINE || p==CdpBtBenchProfile.VOLVO_FH4_EBS
            val tag=if(id==null)null else if(isVolvo)"Номер оборудования · "+id.take(95) else "Получен ответ на запрос идентификации"
            val note=tag ?: state.label
            fun linkResult(outcome:MiniBenchOutcome,noteText:String,unclosed:Boolean=false):MiniBenchResult {
                val row=MiniScanBlock(p.name,p.title,emptyList(),false,linkOnly=true,
                    readNote=if(unclosed)"Завершение сеанса не подтверждено." else if(tag==null)note else null,
                    responded=tag!=null,ecuIdentity=tag)
                return MiniBenchResult(outcome,noteText,blocks=listOf(row),transportIssue=unclosed)
            }
            event(if(id!=null)"FIELD_ID_REPLY" else "FIELD_"+state.name)
            if(id!=null && CdpRouteMatch.scaniaList(p) && ScaniaS6.hasIdentity(reply))
                return readList(p,ask,event)
            // An unrecognized logical frame still needs the matching close.
            // Never use a delayed frame from an interrupted read as a close ACK.
            val closed=try{ask(route.adapter.closing,5000L)=="*1" && KnorrRead.idle { cmd->ask(cmd,5000L) }}
                catch(e:Exception){if(e is InterruptedException)Thread.currentThread().interrupt();false}
            if(!closed)return linkResult(MiniBenchOutcome.FAILED,
                note+". Готовность адаптера после закрытия не подтверждена. Ошибки не прочитаны.",true)
            event("FIELD_CLOSE_OK")
            if(id==null && (state==CdpReadObservation.UNKNOWN || state==CdpReadObservation.CABLE_REJECTED ||
                (p==CdpBtBenchProfile.VOLVO_FH4_ENGINE && state!=CdpReadObservation.NO_DATA)))
                return linkResult(MiniBenchOutcome.FAILED,note+". Продолжение остановлено. Ошибки не прочитаны.")
            val fallback=route.diagnostic.fallback
            if(fallback!=null && opened && reply=="*255"){
                event("FIELD_EMS_SECOND_ADDRESS")
                return attempt(fallback,ask,event)
            }
            return linkResult(if(id!=null)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.SPP_NO_ECU_DATA,
                note+". Ошибки не запрашивались.")
    }
}
