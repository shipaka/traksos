package ru.traksos.minidiagnostic

internal sealed interface MiniCatalogSession {
    val label:String
    val title:String
    val events:List<String>
    val prefix:String
    fun matches(selection:List<String>,vehicle:String):Boolean
    fun run(ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult
}

internal class MiniManSelection private constructor(
    private val plan:MiniDriverPlan,private val step:MiniDriverStep.Man
):MiniCatalogSession {
    override val prefix="MAN_K3"
    override val title=step.title
    override val label=if(plan.block==null)plan.title+" · "+step.title else plan.title
    override val events=listOf(CONFIRMED,step.profile.id,if(plan.block==null)"MAN_K3_GROUP" else "MAN_K3_SINGLE")
    override fun matches(selection:List<String>,vehicle:String)=selection==events && vehicle==label &&
        plan.isManK3 && plan.current() && step in plan.primary
    override fun run(ask:(String,Long)->String,event:(String)->Unit)=step.profile.run(ask,event)
    companion object {
        const val CONFIRMED="MAN_K3_CABLE_POWER_CONFIRMED"
        const val note="Только MAN TGX с разъёмом HD-OBD X200 на 16 контактов и K-линией на контакте 3. "+
            "Сверьте схему шасси, распределитель X2544 и кабель CDP+. Старый X200 на 12 контактов и CAN на 6/14 не подходят. "+
            "Пробное чтение. Открытия взяты из каталога, запросы и закрытие рассчитаны для тестера F0. "+
            "Список ошибок запрашивается после идентификации. Применимость к машине пока не подтверждена."
        fun request(plan:MiniDriverPlan,step:MiniDriverStep.Man):MiniManSelection {
            require(plan.isManK3 && plan.current() && step in plan.primary)
            return MiniManSelection(plan,step)
        }
    }
}
