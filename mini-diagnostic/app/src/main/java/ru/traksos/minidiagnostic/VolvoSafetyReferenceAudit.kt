package ru.traksos.minidiagnostic

// Secondary safety-critical tables do not establish numerical limits or a repair decision.
// Fail closed for downloaded older copies until an independently reviewed replacement exists.
internal object VolvoSafetyReferenceAudit {
    val families=setOf(BulletinFamily.VOLVO_MID136_WHEEL_ACU,
        BulletinFamily.VOLVO_MID136_ABS_ACU,
        BulletinFamily.VOLVO_MID136_EBS_ACU,
        BulletinFamily.VOLVO_ECS_MID150_SECONDARY,
        BulletinFamily.VOLVO_MID185_APM_SECONDARY,
        BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY)
    const val NOTICE="Предварительная справка. Числовые допуски и распиновка скрыты до подтверждения заводским документом для установленной ревизии."
    fun restricted(namespace:String)=namespace.startsWith("bulletin:") &&
        families.any{namespace=="bulletin:"+it.name}
    fun label(family:BulletinFamily,description:String)=
        if(family in families)"Предварительно: "+description else description
    fun protect(family:BulletinFamily,card:MiniRepairReference)=
        if(family in families)card.copy(
            scope=card.scope+" "+NOTICE,
            measurements=listOf(NOTICE),
            wiring=null,
            originalPageReviewed=false
        )else card
}
