package ru.traksos.minidiagnostic

data class MiniScanBlock(
    val id:String, val title:String, val codes:List<String>, val complete:Boolean,
    val refused:Boolean=false, val linkOnly:Boolean=false, val responded:Boolean=complete || codes.isNotEmpty(),
    val networkSystem:TruckSystem?=null, val faultSpns:Set<Int> = emptySet(),
    val activeResult:String?=null, val storedResult:String?=null, val readNote:String?=null,
    val oemReference:String?=null,
    val ecuIdentity:String?=null,
    val obdDescriptions:Map<String,String> = emptyMap()
) {
    val summary get()=when {
        refused -> "Отказ в чтении"
        readNote!=null && !complete -> readNote
        !responded -> "Ответ не подтверждён"
        linkOnly -> "Есть связь · ошибки не читались"
        activeResult!=null -> buildList {
            if(!complete)add("Чтение не завершено")
            add("Активные · $activeResult")
            if(storedResult!=null)add("Сохранённые · $storedResult")
        }.joinToString("\n")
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
    else -> label
}

// Allison 6th Generation Controls Datalink Communications, 2022-04-14,
// J1939 Source Address Listing, p.40. Decimal preferred addresses only.
// These labels describe a likely role, never establish ECU identity or a route.
private data class MiniSourceRole(val title:String,val system:TruckSystem=TruckSystem.UNKNOWN)
private val miniSourceRoles=mapOf(
    0 to MiniSourceRole(TruckSystem.ENGINE.title,TruckSystem.ENGINE),
    3 to MiniSourceRole(TruckSystem.TRANSMISSION.title,TruckSystem.TRANSMISSION),
    4 to MiniSourceRole("Вторая коробка передач",TruckSystem.TRANSMISSION),
    5 to MiniSourceRole("Селектор передач"),
    6 to MiniSourceRole("Дополнительный селектор передач"),
    7 to MiniSourceRole("Отбор мощности",TruckSystem.BODY),
    11 to MiniSourceRole(TruckSystem.BRAKES.title,TruckSystem.BRAKES),
    // Preferred addresses can identify a second controller on the same axle.
    12 to MiniSourceRole("Тормоза управляемой оси",TruckSystem.BRAKES),
    13 to MiniSourceRole("Тормоза ведущей оси · блок 1",TruckSystem.BRAKES),
    14 to MiniSourceRole("Тормоза ведущей оси · блок 2",TruckSystem.BRAKES),
    15 to MiniSourceRole("Моторный тормоз",TruckSystem.RETARDER),
    16 to MiniSourceRole("Замедлитель трансмиссии",TruckSystem.RETARDER),
    17 to MiniSourceRole("Круиз-контроль"),
    18 to MiniSourceRole("Топливная система"),
    19 to MiniSourceRole("Рулевое управление"),
    20 to MiniSourceRole("Подвеска управляемой оси",TruckSystem.SUSPENSION),
    21 to MiniSourceRole("Подвеска ведущей оси · блок 1",TruckSystem.SUSPENSION),
    22 to MiniSourceRole("Подвеска ведущей оси · блок 2",TruckSystem.SUSPENSION),
    23 to MiniSourceRole(TruckSystem.INSTRUMENTS.title,TruckSystem.INSTRUMENTS),
    24 to MiniSourceRole("Регистратор поездок"),
    33 to MiniSourceRole("Управление кузовом",TruckSystem.BODY),
    39 to MiniSourceRole("Бортовой компьютер"),
    40 to MiniSourceRole("Дисплей кабины"),
    41 to MiniSourceRole("Выпускной тормоз",TruckSystem.RETARDER),
    42 to MiniSourceRole("Контроль дистанции"),
    43 to MiniSourceRole("Бортовая диагностика"),
    45 to MiniSourceRole("Система длительного торможения",TruckSystem.RETARDER),
    49 to MiniSourceRole("Управление кабиной"),
    50 to MiniSourceRole("Дополнительный блок кабины"),
    61 to MiniSourceRole("Очистка выхлопных газов",TruckSystem.AFTERTREATMENT),
    90 to MiniSourceRole("Управление силовым агрегатом"),
    232 to MiniSourceRole("Обработка изображения передней камеры")
)
internal fun miniScanSystem(source:Int)=miniSourceRoles[source]?.system ?: TruckSystem.UNKNOWN

private fun List<CdpJ1939EcuReply>.readStatus(read:CdpEmissionRead,confirmed:Boolean):String {
    val reply=singleOrNull() ?: return if(isEmpty())"нет ответа" else "неоднозначный ответ"
    if(!j1939CompleteSourceList(reply,read))
        return if(reply.codes.isEmpty())"не расшифрованы" else "неполный ответ, кодов ${reply.codes.size}"
    if(!confirmed && reply.codes.isEmpty())return "результат не подтверждён"
    return if(reply.codes.isEmpty())"нет" else reply.codes.size.toString()
}

internal fun miniScanRows(route:CdpJ1939Route,active:CdpJ1939Reply?,stored:CdpJ1939Reply?,
                         includeStored:Boolean,closed:Boolean):List<MiniScanBlock>{
    val activeData=active as? CdpJ1939Reply.Data
    val storedData=stored.takeIf{includeStored} as? CdpJ1939Reply.Data
    val now=activeData?.ecus.orEmpty()
    val past=storedData?.ecus.orEmpty()
    // Group-level missing segments and session closure are separate from
    // valid per-source lists. A partial DM2 is never an all-clear.
    val activeConfirmed=closed && activeData?.noDataSegments==0
    val storedConfirmed=closed && storedData?.noDataSegments==0
    return (now+past).map{it.source}.distinct().map { source ->
        val system=miniScanSystem(source)
        val a=now.filter{it.source==source}
        val b=past.filter{it.source==source}
        val complete=activeConfirmed && a.size==1 &&
            a.all{j1939CompleteSourceList(it,CdpEmissionRead.DM1)} &&
            (!includeStored || (storedConfirmed && b.size==1 &&
                b.all{j1939CompleteSourceList(it,CdpEmissionRead.DM2)}))
        val codes=listOf("Активная" to a,"Сохранённая" to b).flatMap{(state,records)->
            records.flatMap{ecu->ecu.codes.map{code->
                val help=MiniFaultPresentation.j1939(code.spn,code.fmi,system)
                "$state · ${help.code}\n${help.title}\n${help.meaning}"
            }}
        }
        MiniScanBlock("${route.name}/$source",miniSourceRoles[source]?.title ?: "Блок №$source",
            codes,complete,responded=true,networkSystem=system,
            faultSpns=(a+b).flatMap{ecu->ecu.codes.map{it.spn}}.toSet(),
            activeResult=a.readStatus(CdpEmissionRead.DM1,activeConfirmed),
            storedResult=if(includeStored)b.readStatus(CdpEmissionRead.DM2,storedConfirmed) else null)
    }
}

internal val MiniScanBlock.listRead:Boolean
    get()=responded && complete && !refused && !linkOnly

internal fun miniScanSummary(rows:List<MiniScanBlock>,profiles:List<AddressedFaultProfile>):String {
    val checked=rows.filterNot{it.linkOnly}
    val missing=profiles.count{p->p.canReadList && rows.none{it.id==p.name}}
    val read=checked.count{it.listRead}
    val faults=checked.sumOf{it.codes.size}
    val unconfirmed=checked.count{it.id.startsWith("S6_") && !it.responded && !it.complete}
    return buildList {
        add("Блоков прочитано · $read")
        if(faults>0)add("Найдено ошибок · $faults")
        if(unconfirmed>0)add("Адресов без идентификации · "+unconfirmed)
        if(checked.size>read+unconfirmed)add("Не удалось прочитать полностью · "+(checked.size-read-unconfirmed))
        if(missing>0)add("Не проверено · $missing")
        if(rows.any{it.activeResult!=null})add("Названия блоков определены по адресу и могут отличаться.")
    }.joinToString("\n")
}

internal fun MiniSelectedRead.clientBlocks()=blockChoices().filter{it.profile!=null}

internal fun MiniScanBlock.parameterRoute(routes:List<CdpJ1939Route>):CdpJ1939Route? {
    if(!responded || networkSystem==null || '/' !in id)return null
    return routes.singleOrNull{it.name==id.substringBefore('/')}
}


// A preference for displaying network results never selects a physical route or a target.
internal val miniNetworkSystems=miniSourceRoles.values.map{it.system}
    .filterNot{it==TruckSystem.UNKNOWN}.distinct()

internal fun MiniSelectedRead.networkInterest(value:TruckSystem?):TruckSystem? =
    value?.takeIf{it in miniNetworkSystems && system==null && addressedProfiles().isEmpty()}

internal fun MiniSelectedRead.networkEvents(interest:TruckSystem?):List<String> =
    journalEvents()+listOfNotNull(networkInterest(interest)?.let{"NETWORK_INTEREST_"+it.name})

internal fun MiniScanBlock.matchesInterest(interest:TruckSystem?):Boolean =
    responded && interest!=null && interest!=TruckSystem.UNKNOWN && networkSystem==interest

internal fun List<MiniScanBlock>.orderedAnswers(interest:TruckSystem?) =
    filter{it.responded}.sortedWith(compareByDescending<MiniScanBlock>{it.matchesInterest(interest)}
        .thenByDescending{it.codes.size})

internal fun List<MiniScanBlock>.networkInterestResult(events:List<String>):String? {
    val event=events.singleOrNull{it.startsWith("NETWORK_INTEREST_")} ?: return null
    val system=miniNetworkSystems.singleOrNull{event=="NETWORK_INTEREST_"+it.name} ?: return null
    return "NETWORK_ROLE_MATCHES_"+count{it.matchesInterest(system)}
}

internal fun List<MiniScanBlock>.availableSystems() =
    filter{it.responded}.mapNotNull{it.networkSystem}.filter{it in miniNetworkSystems}.distinct()

internal fun MiniScanBlock.displayTitle(rows:List<MiniScanBlock>):String {
    val peers=rows.filter{it.responded && it.title==title}.map{it.id}.sorted()
    val index=peers.indexOf(id)
    return if(peers.size>1 && index>=0)"$title · №${index+1}" else title
}

/** A source selects a previously configured line. DM1/DM2 remain network requests. */
internal fun MiniScanBlock.repeatLine(routes:List<CdpJ1939Route>):CdpJ1939Route? {
    val line=parameterRoute(routes) ?: return null
    val address=id.substringAfter('/').toIntOrNull() ?: return null
    return line.takeIf{address in 0..253 && id=="${line.name}/$address" &&
        miniScanSystem(address)==networkSystem && !linkOnly && !refused}
}
