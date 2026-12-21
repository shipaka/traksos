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
    else -> "Блок $name"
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
