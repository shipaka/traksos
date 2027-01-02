package ru.traksos.minidiagnostic

/** Match the two recorded CDP+ openings only. Other R15 CAN addresses remain manual. */
internal object MiniFh4Read {
    const val note="Только Volvo FH четвёртого поколения 2019 года с D13K или D16K. "+
        "Сверьте прямой кабель и схему XA вашего шасси. Нужна диагностическая CAN 500 кбит/с на контактах 6/14 разъёма X43 (OBD-16). "+
        "Список ошибок UDS запросим только после ответа на F191. На стенде CDP+ вернул *255, чтение на машине пока не подтверждено."

    fun key(profile:CdpBtBenchProfile):String? {
        val key=when(profile){
            CdpBtBenchProfile.VOLVO_FH4_ENGINE -> "A10"
            CdpBtBenchProfile.VOLVO_FH4_EBS -> "A28"
            else -> return null
        }
        return key.takeIf { Routes15.get(it).open==profile.opening }
    }

    fun request(plan:MiniDriverPlan,step:MiniDriverStep.Field):MiniVolvoRead.Request? {
        val v=plan.truck ?: return null
        val key=key(step.profile) ?: return null
        if(v.make!="Volvo" || (v.model!="FH" && v.model!="FH4") || v.exactYear!=2019 ||
            v.system!=null || step !in plan.primary || !plan.current())return null
        return MiniVolvoRead.Request(v,key)
    }
}
