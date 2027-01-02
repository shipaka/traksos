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
        // MAN T18 6th ed., p. 111 and T58 1st ed., p. 47. ECAS2 has no direct
        // K-line. The vehicle management computer forwards its diagnostics to CAN.
        // https://pdfcoffee.com/man-t18-edc7-comon-rail-81992986842-eng-pdf-pdf-free.html
        const val note="Только MAN TGX с разъёмом HD-OBD X200 на 16 контактов и K-линией на контакте 3. "+
            "Сверьте провод 16202, распределитель X2544 и кабель CDP+ по схеме шасси. Старый X200 на 12 контактов и CAN на 6/14 не подходят. "+
            "ECAS2 доступен только через шлюз KWP-on-CAN блока управления автомобилем. Прямой K-линии у ECAS2 нет.\n"+
            "Проверьте комплектацию. Адрес 10 относится к шестицилиндровому EDC7, 14 — к V8 D2868 Евро-5, PriTarder — к D20/D26. "+
            "Для проверки конкретного исполнения выберите нужный блок.\n"+
            "Пробное чтение. Открытия взяты из каталога, запросы и закрытие рассчитаны для тестера F0. "+
            "Список ошибок запрашивается после идентификации. Применимость к машине пока не подтверждена."
        fun request(plan:MiniDriverPlan,step:MiniDriverStep.Man):MiniManSelection {
            require(plan.isManK3 && plan.current() && step in plan.primary)
            return MiniManSelection(plan,step)
        }
    }
}
