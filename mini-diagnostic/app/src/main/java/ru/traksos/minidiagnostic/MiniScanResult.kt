package ru.traksos.minidiagnostic

data class MiniScanBlock(
    val id:String, val title:String, val codes:List<String>, val complete:Boolean,
    val refused:Boolean=false, val linkOnly:Boolean=false, val responded:Boolean=complete || codes.isNotEmpty(),
    val networkSystem:TruckSystem?=null, val faultSpns:Set<Int> = emptySet()
) {
    val summary get()=when {
        refused -> "Отказ в чтении"
        !responded -> "Ответ не подтверждён"
        linkOnly -> "Есть связь · ошибки не читались"
        !complete && codes.isEmpty() -> "Ошибки не прочитаны"
        !complete -> "Неполный ответ · кодов ${codes.size}"
        codes.isEmpty() -> "Ошибок нет"
        else -> "Ошибок ${codes.size}"
    }
}

internal val AddressedFaultProfile.screenName get()=when(this){
    AddressedFaultProfile.MR -> "Двигатель"
    AddressedFaultProfile.BS -> "Тормоза"
    AddressedFaultProfile.GS -> "Коробка передач"
    AddressedFaultProfile.INS -> "Панель приборов"
    AddressedFaultProfile.SUSPENSION -> "Подвеска"
    // Actros 930–934 operating manual, system abbreviations.
    AddressedFaultProfile.FR -> "Управление движением"
    AddressedFaultProfile.GM -> "Основной модуль"
    AddressedFaultProfile.FM -> "Передний модуль"
    AddressedFaultProfile.EAPU -> "Подготовка сжатого воздуха"
}

internal fun miniScanSystem(source:Int)=when(source){
    0 -> TruckSystem.ENGINE
    3 -> TruckSystem.TRANSMISSION
    11 -> TruckSystem.BRAKES
    23 -> TruckSystem.INSTRUMENTS
    else -> TruckSystem.UNKNOWN
}

internal fun miniScanRows(route:CdpJ1939Route,active:CdpJ1939Reply?,stored:CdpJ1939Reply?,
                         includeStored:Boolean,closed:Boolean):List<MiniScanBlock>{
    val now=(active as? CdpJ1939Reply.Data)?.ecus.orEmpty()
    val past=(stored as? CdpJ1939Reply.Data)?.ecus.orEmpty()
    return (now+past).map{it.source}.distinct().map { source ->
        val system=miniScanSystem(source)
        val a=now.filter{it.source==source}
        val b=past.filter{it.source==source}
        val complete=closed && a.size==1 && (!includeStored || b.size==1) &&
            (a+b).all{it.unresolvedRecords==0 && CdpFieldDiagnostic.completeRecords(it)}
        val codes=listOf("Активная" to a,"Сохранённая" to b).flatMap{(state,records)->
            records.flatMap{ecu->ecu.codes.map{code->
                val help=MiniFaultPresentation.j1939(code.spn,code.fmi,system)
                "$state · ${help.code}\n${help.title}\n${help.meaning}"
            }}
        }
        MiniScanBlock("${route.name}/$source",if(system==TruckSystem.UNKNOWN)"Блок №$source" else system.title,
            codes,complete,responded=true,networkSystem=system,
            faultSpns=(a+b).flatMap{ecu->ecu.codes.map{it.spn}}.toSet())
    }
}

internal val MiniScanBlock.listRead:Boolean
    get()=responded && complete && !refused && !linkOnly

internal fun miniScanSummary(rows:List<MiniScanBlock>,profiles:List<AddressedFaultProfile>):String {
    val checked=rows.filterNot{it.linkOnly}
    val missing=profiles.count{p->p.canReadList && rows.none{it.id==p.name}}
    val read=checked.count{it.listRead}
    val faults=checked.sumOf{it.codes.size}
    return buildList {
        add("Блоков прочитано · $read")
        if(faults>0)add("Найдено ошибок · $faults")
        if(checked.size>read)add("Не удалось прочитать полностью · "+(checked.size-read))
        if(missing>0)add("Не проверено · $missing")
    }.joinToString("\n")
}

internal fun MiniSelectedRead.clientBlocks()=blockChoices().filter{it.profile!=null}

internal fun MiniScanBlock.parameterRoute(routes:List<CdpJ1939Route>):CdpJ1939Route? {
    if(!responded || networkSystem==null || '/' !in id)return null
    return routes.singleOrNull{it.name==id.substringBefore('/')}
}
