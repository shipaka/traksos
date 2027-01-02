package ru.traksos.minidiagnostic

/** A projection of the confirmed selection, never an input to a diagnostic request.
 * Keep planned addresses out of the received rows, history and fault counters. */
internal class MiniDriverProgress(plan:MiniDriverPlan, steps:List<MiniDriverStep>) {
    private val scania=MiniDriverStep.Scania in steps
    private val addresses=steps.filterIsInstance<MiniDriverStep.Address>()
    // The same MID can be read under either a standard or a Volvo profile.
    // Keep the result keys distinct even when their adapter openings coincide.
    private fun listId(step:MiniDriverStep):String?=when(step){
        is MiniDriverStep.Volvo -> (if(step.key.startsWith("S"))"SAE1587_" else "VOLVO_")+step.key.uppercase()
        is MiniDriverStep.Uds -> step.id
        is MiniDriverStep.Man -> step.profile.id
        is MiniDriverStep.Catalog500 -> step.profile.id
        is MiniDriverStep.Field -> when(step.profile){
            CdpBtBenchProfile.SCANIA_S_ENGINE_18,CdpBtBenchProfile.SCANIA_S_COORDINATOR -> step.profile.name
            else -> MiniFh4Read.key(step.profile)?.let{"VOLVO_"+it}
        }
        else -> null
    }
    private val lists=when {
        scania -> ScaniaS6.targets(plan.block?.scaniaAddress,plan.scaniaPass)
            .map{"S6_"+it to ScaniaS6.candidateTitle(it)}
        else -> steps.mapNotNull{step->
            if(step is MiniDriverStep.Address && step.profile.canReadList)step.profile.name to step.title
            else listId(step)?.let{it to step.title}
        }
    }
    private val links=addresses.filterNot{it.profile.canReadList}.map{it.profile.name to it.title}
    val linkIds=links.map{it.first}.toSet()
    private val obd=lists.isNotEmpty() && steps.any{it is MiniDriverStep.Engine}
    val queue=buildList {
        addAll(lists)
        addAll(links)
        if(obd)add("OBD_ENGINE" to "Двигатель и выбросы · OBD")
    }

    fun current(step:MiniDriverStep):String?=when(step){
        MiniDriverStep.Scania -> lists.firstOrNull()?.first
        is MiniDriverStep.Address -> step.profile.name
        is MiniDriverStep.Engine -> if(obd)"OBD_ENGINE" else null
        else -> listId(step)
    }

    fun label(step:MiniDriverStep,index:Int,count:Int,title:String):String=when{
        step==MiniDriverStep.Scania -> "Scania · подключение к адаптеру"
        obd && step is MiniDriverStep.Engine -> "Дополнительно · двигатель и выбросы по OBD"
        step is MiniDriverStep.Address -> "Проверка "+(index+1)+" из "+addresses.size+" · "+title
        else -> (index+1).toString()+" из "+count+" · "+title
    }

    // One step may contain many rows or none. A later successful step cannot
    // fill an earlier gap, even if every displayed list happens to be complete.
    fun resultRow(step:MiniDriverStep,reply:MiniBenchResult,row:MiniScanBlock):MiniScanBlock {
        if(lists.size<2 || reply.outcome!=MiniBenchOutcome.SPP_NO_ECU_DATA || reply.transportIssue ||
            reply.journalIssue || reply.blocks.size!=1 || !row.silentProbe() ||
            row.id!=listId(step) || !step.canBeOption())return row
        return row.copy(catalogSilence=true)
    }

    fun missing(step:MiniDriverStep,reply:MiniBenchResult,known:Set<String> = emptySet()):Boolean {
        val single=reply.blocks.singleOrNull()
        if(single!=null && single.id !in known && resultRow(step,reply,single).equipmentCandidate() &&
            step!=MiniDriverStep.Scania)return false
        if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED || reply.transportIssue ||
            reply.journalIssue || reply.blocks.isEmpty())return true
        listId(step)?.let{id->
            val row=reply.blocks.singleOrNull() ?: return true
            return row.id!=rowId(id,reply.blocks) || !row.listRead
        }
        val rows=reply.blocks.associateBy{it.id}
        return when(step){
            MiniDriverStep.Scania -> {
                // A missing event is not a clean no-data result. Never treat a
                // single target, an aborted run or zero answers as optional.
                val observed=lists.map{rows[it.first] ?: return true}
                val board=miniBlockBoard(observed,lists,null,false,false,known=known)
                board.read==0 || board.incomplete
            }
            is MiniDriverStep.Address -> {
                val row=rows[step.profile.name] ?: return true
                if(step.profile.canReadList)!row.listRead
                else !(row.linkOnly && row.responded && row.complete && !row.refused)
            }
            is MiniDriverStep.Engine -> if(step.profile==MiniObdVehicle.YMZ_AUTO &&
                rows.keys.all{it.startsWith(CdpJ1939Eobd.RESULT_KEY+"/")})rows.values.any{!it.listRead}
                else rows["OBD_ENGINE"]?.listRead!=true
            else -> rows.values.any{!it.responded || it.refused || (!it.linkOnly && !it.complete)}
        }
    }

    // An engine answered on either 18DA or its fallback 1CDA. Keep actual
    // result IDs intact, projecting the expected slot onto the replying route.
    private fun rowId(id:String,blocks:List<MiniScanBlock>):String {
        if(id==CdpBtBenchProfile.SCANIA_S_ENGINE_18.name &&
            blocks.any{it.id==CdpBtBenchProfile.SCANIA_S_ENGINE_1C.name} &&
            blocks.none{it.id==id})return CdpBtBenchProfile.SCANIA_S_ENGINE_1C.name
        return id
    }
    fun visibleQueue(blocks:List<MiniScanBlock>)=queue.map{rowId(it.first,blocks) to it.second}

    fun summary(blocks:List<MiniScanBlock>,obdStarted:Boolean):String {
        if(lists.isEmpty())return ""
        val rows=blocks.associateBy{it.id}
        val read=lists.count{rows[rowId(it.first,blocks)]?.listRead==true}
        return buildList {
            val heading=if(obd)"Фирменные списки ошибок" else "Списки ошибок получены"
            add(heading+" · "+read)
            add("Адресов в плане · "+lists.size)
            if(links.isNotEmpty()){
                val confirmed=linkIds.count{id->rows[id]?.let{it.linkOnly && it.complete && it.responded && !it.refused}==true}
                add("Только связь · ответили "+confirmed+" · проверок в плане "+links.size)
            }
            if(obd){
                val row=rows["OBD_ENGINE"]
                add("Двигатель по OBD · "+when{
                    !obdStarted -> "не проверен"
                    row?.listRead==true -> "оба списка получены"
                    row?.responded==true -> "списки получены не полностью"
                    else -> "списки не получены"
                })
            }
        }.joinToString("\n")
    }
}
