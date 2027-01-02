package ru.traksos.minidiagnostic

/** Only the selected 2018 S profile can offer these optional catalogue addresses.
 * A result at one opening never authorises a second command on another target. */
internal class MiniScania500Route private constructor(
    private val plan:MiniDriverPlan, private val step:MiniDriverStep.Catalog500, private val extra:Boolean
):MiniCatalogSession {
    override val prefix="SCANIA500"
    override val title get()=profile.title
    override fun run(ask:(String,Long)->String,event:(String)->Unit)=profile.run(ask,event)
    val profile get()=step.profile
    override val label=plan.title+" · "+step.title
    override val events=listOf(CONFIRMED,"SCANIA500_"+profile.name,if(extra)"SCANIA500_GROUP" else "SCANIA500_SINGLE")
    override fun matches(selection:List<String>,vehicle:String)=selection==events && vehicle==label && eligible(plan,step,extra)
    companion object {
        const val CONFIRMED="SCANIA500_CABLE_POWER_CONFIRMED"
        const val note="Пробное чтение Scania S 2018 с DC16. Сверьте комплектацию и диагностическую CAN 500 кбит/с по схеме шасси. "+
            "В каталоге есть 3 полные пары. Ещё 24 адреса запроса рассчитаны по адресам ответа. Команды составлены по образцу Scania S. На машине чтение пока не подтверждено."
        fun offered(v:MiniSelectedRead)=v.make=="Scania" && v.model=="S" && v.exactYear==2018 && v.system==null
        private fun eligible(plan:MiniDriverPlan,step:MiniDriverStep.Catalog500,extra:Boolean):Boolean {
            val v=plan.truck ?: return false
            if(!offered(v) || !plan.current())return false
            return if(extra)plan.block==null && step in plan.extra
                else plan.block?.step==step && plan.primary.singleOrNull()==step
        }
        fun request(plan:MiniDriverPlan,step:MiniDriverStep.Catalog500,extra:Boolean):MiniScania500Route {
            require(eligible(plan,step,extra))
            return MiniScania500Route(plan,step,extra)
        }
    }
}
