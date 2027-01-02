package ru.traksos.minidiagnostic

/** A projection of the confirmed selection, never an input to a diagnostic request.
 * Keep planned addresses out of the received rows, history and fault counters. */
internal class MiniDriverProgress(plan:MiniDriverPlan, steps:List<MiniDriverStep>) {
    private val scania=MiniDriverStep.Scania in steps
    private val addresses=steps.filterIsInstance<MiniDriverStep.Address>()
    private val lists=when {
        scania -> ScaniaS6.targets(plan.block?.scaniaAddress,plan.scaniaPass)
            .map{"S6_"+it to ScaniaS6.candidateTitle(it)}
        else -> addresses.filter{it.profile.canReadList}.map{it.profile.name to it.title}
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
        else -> null
    }

    fun label(step:MiniDriverStep,index:Int,count:Int,title:String):String=when{
        step==MiniDriverStep.Scania -> "Scania · подключение к адаптеру"
        obd && step is MiniDriverStep.Engine -> "Дополнительно · двигатель и выбросы по OBD"
        step is MiniDriverStep.Address -> "Блок "+(index+1)+" из "+addresses.size+" · "+title
        else -> (index+1).toString()+" из "+count+" · "+title
    }

    // One step may contain many rows or none. A later successful step cannot
    // fill an earlier gap, even if every displayed list happens to be complete.
    fun missing(step:MiniDriverStep,reply:MiniBenchResult):Boolean {
        if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED || reply.transportIssue ||
            reply.journalIssue || reply.blocks.isEmpty())return true
        val rows=reply.blocks.associateBy{it.id}
        return when(step){
            MiniDriverStep.Scania -> lists.any{rows[it.first]?.listRead!=true}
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

    fun summary(blocks:List<MiniScanBlock>,obdStarted:Boolean):String {
        if(lists.isEmpty())return ""
        val rows=blocks.associateBy{it.id}
        val read=lists.count{rows[it.first]?.listRead==true}
        return buildList {
            val heading=if(obd)"Фирменные списки ошибок" else "Списки ошибок получены"
            add(heading+" · "+read+" из "+lists.size)
            if(links.isNotEmpty()){
                val confirmed=linkIds.count{id->rows[id]?.let{it.linkOnly && it.complete && it.responded && !it.refused}==true}
                add("Только связь · ответили "+confirmed+" из "+links.size)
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
