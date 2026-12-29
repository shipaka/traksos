package ru.traksos.minidiagnostic

/** Only a classification of the supplied 429 wildcard keys. No MID -> CAN
 * conversion and no substitution of the FA tester for F1/F9. */
internal object MiniIncompleteProfiles {
    enum class Kind { MID_CANDIDATE, CAN_SHAPE, SHORT, NONSTANDARD }
    fun classify(r:MiniAutocomMatrix.Row):Kind? = when {
        r.family=="*" && r.make in setOf("Volvo","Renault Trucks") &&
            r.id.length==2 && (r.id.toIntOrNull(16) ?: -1) in 128..255 -> Kind.MID_CANDIDATE
        r.family!="6*" && r.family!="*" -> null
        r.id.length==8 && CdpCanAddressEvidence.physicalShape(r.id.toIntOrNull(16) ?: -1,true) -> Kind.CAN_SHAPE
        r.id.length==2 -> Kind.SHORT
        else -> Kind.NONSTANDARD
    }
    val groups by lazy { MiniAutocomMatrix.rows.mapNotNull{r->classify(r)?.let{it to r}}
        .groupBy({it.first},{it.second}) }

    // Explicit installation options, not assertions about a production series.
    // Renault DXi training also shows 6/14 vacant on some vehicles. Only a
    // confirmed J1939 engine port is eligible. No FMS, ISO CAN or J1708.
    private const val ENGINE=" · проверенный EOBD J1939 250 (6/14)"
    private const val DEUTSCH=" · Type I J1939 250 (C/D → 6/14)"
    data class Variant(val make:String,val base:String,val years:IntRange,val nine:Boolean){
        val label=base+when {
            make=="MAN" -> " · X200 16 контактов · J1939 250 (6/14)"
            nine -> DEUTSCH
            else -> ENGINE
        }
        val note=if(make=="MAN")
            (if(base in setOf("TGA","TGM","TGL"))"Сверьте исполнение HD-OBD по MAN T69. K-line на контакте 3 не используется. " else "")+
            "Только X200 на 16 контактов. Подтвердите по схеме шасси диагностическую сеть SAE J1939 250 кбит/с на 6 (H) и 14 (L) и прямой кабель CDP+. Для 12 контактов, неизвестной скорости или другой сети этот вариант не подходит. Общий опрос, без фирменного KWP."
            else if(nine)"Только чёрный Deutsch Type I, J1939 250. Переходник CDP+ соединяет C с 6 и D с 14."
            else "Только проверенный разъём диагностики двигателя J1939 250, H на 6 и L на 14, прямой кабель CDP+. Для J1708, ISO CAN или неизвестной схемы выберите обычную модель."
        val event=if(make=="MAN")"MAN_X200_J1939_614_250" else if(nine)"TYPE_I_CD_614_250" else "ENGINE_EOBD_614_250"
    }
    val variants=buildList {
        // #2222. Picker window only. No route until the operator verifies this chassis.
        for(model in listOf("TGX","TGS"))add(Variant("MAN",model,2012..2026,false))
        // MAN T69 pp. 2-34..36. Menu windows only; X200 also names the older socket.
        for(model in listOf("TGL","TGM"))add(Variant("MAN",model,2006..2013,false))
        add(Variant("MAN","TGA",2006..2008,false))
        for(model in listOf("VN","VHD"))add(Variant("Volvo",model,2006..2012,true))
        for(model in listOf("FH","FH12","FH13","FH16","FM","FM9","FM11","FM12","FM13","FL","FE"))
            add(Variant("Volvo",model,2006..2013,false))
        for(model in listOf("Premium","Magnum","Midlum","Kerax"))
            add(Variant("Renault Trucks",model,2006..2013,false))
    }
    private val byLabel=variants.associateBy{it.make to it.label}
    fun years(make:String?,model:String?)=if(make==null || model==null)null else byLabel[make to model]?.years
    fun exact(v:MiniSelectedRead)=byLabel[v.make to v.model]?.takeIf{v.system==null && v.year in it.years}
    fun alternative(v:MiniSelectedRead)=variants.singleOrNull{
        v.system==null && v.make==it.make && v.model==it.base && v.year in it.years
    }
    fun coverage(make:String):String? {
        val mid=groups[Kind.MID_CANDIDATE].orEmpty().filter{it.make==make}
        if(mid.isNotEmpty())return "В базе марки есть короткие идентификаторы MID. Они не определяют разъём и скорость."
        val can=groups[Kind.CAN_SHAPE].orEmpty().filter{it.make==make}
        return if(can.isEmpty())null else "В базе марки есть идентификаторы CAN без точной команды подключения."
    }
    fun expand(t:TruckCandidate):TruckCandidate {
        val options=variants.filter{it.make==t.maker}.associateBy{it.base}
        if(options.isEmpty())return t
        return t.copy(families=t.families.flatMap{listOfNotNull(it,options[it]?.label)})
    }
}
