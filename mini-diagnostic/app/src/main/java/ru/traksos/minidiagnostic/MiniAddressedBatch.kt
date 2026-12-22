package ru.traksos.minidiagnostic

/** Sequential read-only batch. Each entry uses the existing single-ECU
 * driver, its own RFCOMM connection and journal. No inferred address. */
internal class MiniAddressedBatch private constructor(
    val selection:MiniSelectedRead, val precheck:Boolean,
    private val profiles:List<AddressedFaultProfile>, private val index:Int,
    private val reports:List<String>
){
    val current get()=profiles[index]
    fun progressLabel()="Блок ${index+1}/${profiles.size} · ${current.label}"
    fun reportPrefix()=if(reports.isEmpty()) "" else reports.joinToString("\n\n",postfix="\n\n")
    data class Finished(val report:String,val next:MiniAddressedBatch?)
    fun finish(result:MiniBenchResult,active:Boolean):Finished {
        val ok=result.outcome==MiniBenchOutcome.SPP_CONNECTED && !result.journalIssue && !result.transportIssue
        val skipped=result.outcome==MiniBenchOutcome.FAILED && result.addressedCleanRefusal && !result.journalIssue && !result.transportIssue
        val rows=reports+(progressLabel()+" · "+(if(ok)"прочитан" else if(skipped)"пропущен, адаптер свободен" else "не подтверждён")+"\n"+result.message)
        val remaining=profiles.drop(index+1)
        val next=if((ok || skipped) && active && remaining.isNotEmpty())MiniAddressedBatch(selection,precheck,profiles,index+1,rows) else null
        val tail=when{
            next!=null -> "Следующий блок: "+next.current.label
            remaining.isNotEmpty() -> "Не опрашивались: "+remaining.joinToString{it.name}
            ok -> "Последний блок прочитан."
            skipped -> "Последний блок пропущен."
            else -> "Последний блок не подтверждён."
        }
        return Finished(rows.joinToString("\n\n")+"\n\n"+tail,next)
    }
    companion object {
        fun start(selection:MiniSelectedRead,precheck:Boolean):MiniAddressedBatch? {
            val profiles=selection.addressedProfiles().filter{it.canReadList}
            if(profiles.size<2)return null
            return MiniAddressedBatch(selection,precheck,profiles,0,emptyList())
        }
    }
}
