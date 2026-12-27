package ru.traksos.minidiagnostic

/** One observed opening only. No fallback to a different connector or protocol. */
internal object CdpFieldRead {
    private val allowed=setOf(
        CdpBtBenchProfile.ISUZU_F_ENGINE,CdpBtBenchProfile.ISUZU_N_ENGINE,
        CdpBtBenchProfile.SCANIA_S_ENGINE_18,CdpBtBenchProfile.SCANIA_S_ENGINE_1C,
        CdpBtBenchProfile.SCANIA_S_COORDINATOR,CdpBtBenchProfile.VOLVO_FH4_ENGINE,
        CdpBtBenchProfile.VOLVO_FH4_EBS,CdpBtBenchProfile.TEBS_FRONT,CdpBtBenchProfile.WKS2_FRONT)
    fun supports(p:CdpBtBenchProfile)=p in allowed
    fun entry(p:CdpBtBenchProfile)=supports(p) && p!=CdpBtBenchProfile.SCANIA_S_ENGINE_1C
    fun events(p:CdpBtBenchProfile):List<String>{
        require(entry(p))
        return listOf("FIELD_CABLE_POWER_CONFIRMED","FIELD_PROFILE_"+p.name)
    }
    fun valid(p:CdpBtBenchProfile,events:List<String>) =
        events==listOf("BT_BENCH_ISOLATED_CONFIRMED","BT_BENCH_PROFILE_"+p.name) ||
            (entry(p) && events==this.events(p))

    fun identity(p:CdpBtBenchProfile,reply:String):String? {
        if(!supports(p))return null
        val prefix=when(p){
            CdpBtBenchProfile.VOLVO_FH4_ENGINE,CdpBtBenchProfile.VOLVO_FH4_EBS -> "*98 241 145 "
            else -> if(p.next=="*608_1A_80")"*90 128 " else return null
        }
        if(!reply.startsWith(prefix))return null
        val parts=reply.removePrefix(prefix).split(' ')
        if(parts.size !in 1..1024)return null
        val bytes=parts.map { word ->
            val n=word.toIntOrNull() ?: return null
            if(n !in 0..255 || word!=n.toString())return null
            n
        }
        if(bytes.all{it==0 || it==255})return null
        return bytes.joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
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
        require(CdpRouteMatch.scaniaList(p))
        var records:List<String>?=null
        var closed=false
        var requested=false
        try {
            val status=Regex("[*]1 [0-9]{4}")
            val ready=status.matches(ask("*203",5000L)) &&
                (p==CdpBtBenchProfile.SCANIA_S_COORDINATOR || status.matches(ask("*203",5000L)))
            if(ready){
                event("FIELD_SCANIA_LIST_REQUEST")
                requested=true
                records=MiniScaniaRead.records(ask("*608_17_FF_FF",5000L))
                event(if(records==null)"FIELD_LIST_UNRECOGNIZED" else "FIELD_LIST_RECEIVED")
            }
            closed=ask(p.closing,5000L)=="*1" && KnorrRead.idle{cmd->ask(cmd,5000L)}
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
            blocks=listOf(MiniScanBlock(p.name,p.title,codes.orEmpty(),complete,responded=true)))
    }
    internal fun attempt(p:CdpBtBenchProfile,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
            require(supports(p))
            fun failed(note:String)=MiniBenchResult(MiniBenchOutcome.FAILED,note+" Ошибки не прочитаны.")
            event("FIELD_OPEN_"+p.name)
            var reply=ask(p.opening,p.waitMs)
            val next=p.next
            val opened=reply=="*256"
            if(opened && next!=null){
                check(next=="*606T" || next=="*608_1A_80")
                event("FIELD_SETUP_ACK")
                reply=ask(next,if(next=="*606T")35000L else 5000L)
            }
            val id=if(next==null || opened)identity(p,reply) else null
            val state=if(reply.isEmpty() && opened && next=="*606T")CdpReadObservation.NO_FRAME
                else CdpReadObservation.exact(reply)
            val note=if(id!=null)"Получен ответ на запрос идентификации · "+id else state.label
            event(if(id!=null)"FIELD_ID_REPLY" else "FIELD_"+state.name)
            if(id!=null && CdpRouteMatch.scaniaList(p) && ScaniaS6.hasIdentity(reply))
                return readList(p,ask,event)
            if(id==null && state==CdpReadObservation.UNKNOWN)
                return failed(note+". Сеанс остановлен, сохраните журнал.")
            if(ask(p.closing,5000L)!="*1" || !KnorrRead.idle { cmd->ask(cmd,5000L) })
                return failed(note+". Готовность адаптера после закрытия не подтверждена.")
            event("FIELD_CLOSE_OK")
            if(p==CdpBtBenchProfile.SCANIA_S_ENGINE_18 && opened && reply=="*255"){
                event("FIELD_EMS_SECOND_ADDRESS")
                return attempt(CdpBtBenchProfile.SCANIA_S_ENGINE_1C,ask,event)
            }
            return MiniBenchResult(if(id!=null)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.SPP_NO_ECU_DATA,
                note+". Ошибки не запрашивались.")
    }
}
