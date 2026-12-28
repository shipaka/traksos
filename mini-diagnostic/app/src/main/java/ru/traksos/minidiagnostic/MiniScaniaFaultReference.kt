package ru.traksos.minidiagnostic

/** Display-only bridge from the specific answered block to existing scoped
 * secondary reference rows. Never infer activity, replace raw records or
 * transfer a numeric code between families. */
internal object MiniScaniaFaultReference {
    const val cuv="SCANIA_CUV_1943668_REF"
    const val ecas="SCANIA_ECAS_1851677_REF"
    const val bms="SCANIA_BMS_EBS5_UNCONFIRMED_REF"
    const val icl="SCANIA_ICL2_C_UNCONFIRMED_REF"
    const val coo="SCANIA_COO7X_UNCONFIRMED_REF"
    const val ems="SCANIA_EMS_S6_UNCONFIRMED_REF"
    const val ambiguityTitle="Неоднозначная расшифровка"
    const val acc="SCANIA_ACC_VERSION_UNCONFIRMED_REF"
    fun scope(address:String,title:String,first:String?):String? {
        val raw=first?.let{ScaniaS6.payload(it,"*90 128 ")} ?: return null
        // The fixed CUV part fingerprint is observed in the user field replay.
        // Match only the known part prefix at its recorded offset and the
        // independently verified Hella CUV 1.00 identity/length. Do not retain
        // any other substring of the identity or expose serial numbers.
        if(address=="1E" && title=="Видимость · Hella CUV 1.00" &&
            ScaniaRecordedIdentity.label(address,first,"Видимость")==title &&
            raw.take(7).map{it.toInt() and 255}=="1943668".map{it.code})
            return cuv
        if(address=="2F" && title=="Задняя подвеска · WABCO ECAS CAN2" &&
            ScaniaRecordedIdentity.label(address,first,"Задняя подвеска")==title &&
            raw.take(7).map{it.toInt() and 255}=="1851677".map{it.code})
            return ecas
        if(address=="00" && (title=="Двигатель EMS S6" ||
                ScaniaRecordedIdentity.label(address,first,"Двигатель EMS S6")==title) &&
            ScaniaS6.match(0,first))return ems
        if(address=="0B" && title=="Тормоза EBS · Knorr-Bremse BMS EBS5" &&
            ScaniaRecordedIdentity.label(address,first,"Тормоза EBS")==title)return bms
        if(address=="17" && title=="Приборы · ICL2 C" &&
            ScaniaRecordedIdentity.label(address,first,"Приборы")==title)return icl
        // Field COO7x identity has a separate exact observed length (154);
        // existing 161-byte fingerprint remains supported independently.
        if(address=="27" && title in setOf("Координатор COO","Координатор COO · COO7x") &&
            ScaniaS6.match(6,first) && raw.size in setOf(154,161) &&
            String(raw,Charsets.ISO_8859_1).startsWith("COO7x",119))return coo
        if(address=="19" && title=="Климат ACC" && ScaniaRecordedIdentity.acc(address,first))
            return acc
        return null
    }
    fun ambiguous(scope:String?,raw:String):Boolean =
        scope==ems && raw.substringBefore('\n')=="Код 8704"
    fun display(scope:String?,raw:String):String? {
        val number=Regex("Код ([0-9]{1,5})").matchEntire(raw.substringBefore('\n'))?.groupValues?.get(1) ?: return null
        if(ambiguous(scope,raw))return listOf(
            raw.substringBefore('\n'),ambiguityTitle,
            "1. SCR: обрыв в электрической цепи датчика NOx после катализатора.",
            "Номера ЭБУ по вторичному источнику: 2110164 / 2110165 / 2110166 / 2110162 / 2110116 / 2098547 / 2098546 / 2098545 / 2096902 / 2096901.",
            "2. Датчик давления наддува: напряжение цепи выше допустимого диапазона.",
            "Номера ЭБУ по вторичному источнику: 2098557 / 2098556 / 2110163 / 2110160.",
            "Оба значения справочные. Номер и версия ПО именно этого ЭБУ не подтверждены. Выбор двигателя сам по себе не подтверждает значение. Не менять детали по одному коду.",
            "Источники: https://truckmanualshub.com/scania-ems-fault-codes-8192-11175/ ; https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-8192-11175/",
            "Активность ошибки не установлена"
        ).plus(raw.lines().drop(1)).joinToString("\n")
        (MiniScaniaFieldCandidates.find(scope,number) ?: MiniLocalCodes.scania(scope,number))?.let{row->
            return listOf(raw.substringBefore('\n'),
                "Справочно: версия ЭБУ не подтверждена · "+row.meaning,
                "Область источника: "+row.sourceScope,"Источник: "+row.source,
                "Активность ошибки не установлена").plus(raw.lines().drop(1)).joinToString("\n")
        }
        val (family,key,qualification)=when(scope){
            cuv->Triple(BulletinFamily.SCANIA_VIS_CUV_R13,"VIS/CUV ","Вторичный справочник для номера ЭБУ 1943668 (ПО уточнить)")
            ecas->Triple(BulletinFamily.SCANIA_SMS_6_REF,"SMS ","Вторичный справочник для номера ЭБУ 1851677 (ПО уточнить)")
            acc->Triple(BulletinFamily.SCANIA_CCS_ACC_R11,"CCS/ACC ","Справочно: версия ЭБУ не подтверждена")
            else->return null
        }
        val row=TruckBulletinCatalog.lookup(family,key+number) ?: return null
        return listOf(raw.substringBefore('\n'),qualification+": "+row.description,
            "Источник: "+row.source,"Активность ошибки не установлена")
            .plus(raw.lines().drop(1)).joinToString("\n")
    }
}
