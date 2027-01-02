package ru.traksos.minidiagnostic

/** Keep the two recorded openings separate from the explicitly selected catalogue extension. */
internal object MiniFh4Read {
    const val note="Только Volvo FH четвёртого поколения 2019 года с D13K или D16K. "+
        "Сверьте прямой кабель и схему XA вашего шасси. Нужна диагностическая CAN 500 кбит/с на контактах 6/14 разъёма X43 (OBD-16). "+
        "Список ошибок UDS запросим только после ответа на F191. На стенде CDP+ вернул *255, чтение на машине пока не подтверждено."

    const val extended="Опрос по расчётным адресам Volvo FH4 2019 с D13K или D16K. Сверьте диагностическую CAN 500 кбит/с на 6/14 разъёма X43 и схему XA. "+
        "Для каждого блока сначала проверим ответ на F191. Чтение по этим адресам на машине пока не подтверждено."

    // R15 18DA only, tester F2. Do not infer an address from a nearby model or a 1F40 entry.
    val more by lazy {
        listOf("11","18","20","21","22","23","24","25","26","30","40","41","50","51","52",
            "53","60","61","62","63","80","82","98","A0","A1","A2","C0","E6","EE").map{suffix->
            val p=Routes15.get("A"+suffix)
            require(p.source=="catalog_calculation" && p.tx=="18DA"+suffix+"F2" && p.rx=="18DAF2"+suffix &&
                p.open=="*668_1_500_"+p.tx+"_"+p.rx+"_000_"+p.tx+"_02_3E_00_00_00_00_00_00_050_22_F1_91#")
            MiniDriverStep.Volvo(p.key)
        }
    }
    fun offered(v:MiniSelectedRead)=v.make=="Volvo" && v.model in setOf("FH","FH4") &&
        v.exactYear==2019 && v.system==null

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
