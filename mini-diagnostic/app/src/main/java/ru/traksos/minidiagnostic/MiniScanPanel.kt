package ru.traksos.minidiagnostic

import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniScanPanel(rows:List<MiniScanBlock>,available:List<AddressedFaultProfile>,
    focus:String?,started:Boolean,busy:Boolean,enabled:Boolean,notice:String,
    select:(String?)->Unit,read:(AddressedFaultProfile?)->Unit,cancel:()->Unit,interest:TruckSystem?=null,
    generalAllowed:Boolean=true,showingPrevious:Boolean=false,state:MiniScanState,vehicle:String){
    val reading=busy && state.running && !state.parametersOnly
    val target=available.firstOrNull{it.name==focus}
    val item=if(focus!=null)miniBlockBoard(rows,state.blockPlan,state.currentId,reading,showingPrevious,interest,state.oldIds,gearbox=state.gearbox.value)
        .items.firstOrNull{it.id==focus} else null
    if(focus!=null){
        if(item!=null)MiniBlockDetail(item)
        else Text(target?.screenName ?: focus,style=MaterialTheme.typography.headlineSmall)
    }
    if(busy){
        if(!reading || focus!=null)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(state.running && notice.isNotBlank())Text(notice,style=MaterialTheme.typography.bodyMedium)
        OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){
            Text(if(state.running)"Остановить чтение" else "Остановить подключение")
        }
    }else{
        if(focus==null && !started){
            if(enabled)Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            Button(onClick={read(null)},enabled=enabled && generalAllowed,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                Text("Читать машину")
            }
        }
        if(state.failedTargets.isNotBlank())Text(state.failedTargets,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodyMedium)
        if(notice.isNotBlank())Text(notice,color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodyMedium)
    }
    if(focus!=null){
        if(item!=null)MiniBlockCodes(item,vehicle,enabled=!busy)
        if(!busy && target!=null){
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={read(target)},enabled=enabled,modifier=Modifier.fillMaxWidth()){
                Text(if(target.canReadList)"Читать блок" else "Проверить связь")
            }
        }
        if(!busy)TextButton(onClick={select(null)}){Text("К списку блоков")}
        return
    }
    if(!started)return
    if(interest!=null && !busy){
        val count=rows.count{it.matchesInterest(interest) && (showingPrevious || it.id !in state.oldIds)}
        Text(if(count==0)interest.title+" · среди ответов система не определена. Состояние неизвестно."
            else interest.title+" · ответили блоки · "+count,fontWeight=FontWeight.Bold)
    }
    MiniBlockOverview(rows,state.blockPlan,state.currentId,reading,showingPrevious,select,interest,
        state.oldIds,locked=busy,filterState=state.filterState,gearboxState=state.gearbox,pageState=state.page)
    if(!busy){
        Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick={read(null)},enabled=enabled && generalAllowed,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
            Text("Повторить чтение машины")
        }
    }
}

internal class MiniScanState {
    var blockPlan by mutableStateOf(emptyList<Pair<String,String>>())
    var currentId by mutableStateOf<String?>(null)
    var oldIds by mutableStateOf(emptySet<String>())
    var parametersOnly by mutableStateOf(false)
    val page=mutableIntStateOf(0)
    val filterState=mutableStateOf(MiniBlockFilter.ALL)
    val gearbox=mutableStateOf(MiniGearbox.UNKNOWN)
    var failedTargets by mutableStateOf("")
        private set
    private var previousPlan=emptyList<Pair<String,String>>()
    var displaySession by mutableStateOf<Long?>(null)
    var selectedView by mutableStateOf<MiniSelectedBlockView?>(null)
    fun clearDisplaySession(){
        displaySession=null
        selectedView=null
    }
    // A block-specific Actros selection has a system, while the parent catalogue has none.
    // This comparison is for its OEM index only. Full reports and SAE keep exact scope.
    fun sameOemBlock(truck:MiniSelectedRead?,attempt:MiniSelectedRead?,alias:String,attemptAlias:String,
        branch:MiniReadBranch,origin:MiniReadBranch,generic:Boolean):Boolean{
        if(generic || branch!=MiniReadBranch.OEM || origin!=branch || alias.trim()!=attemptAlias ||
            truck==null || attempt==null)return false
        if(truck==attempt)return true
        val system=attempt.system ?: return false
        val target=blockPlan.singleOrNull()?.first ?: return false
        return truck.system==null && truck.forSystem(system)==attempt &&
            attempt.addressedProfiles().any{it.name==target}
    }
    fun resultBlocks(exact:Boolean,selectedSession:Long?,liveSession:Long):MiniBlockSnapshot?{
        if(!exact || liveSession<=0L)return null
        selectedView?.let{view->
            val visible=view.visible(exact,selectedSession,liveSession)
            return if(visible.isEmpty())null else MiniBlockSnapshot(visible,previous=view.previous,notice=view.notice)
        }
        if(displaySession!=liveSession || !started || parametersOnly)return null
        return MiniBlockSnapshot(rows,blockPlan,currentId,showingPrevious,oldIds,
            listOf(failedTargets,notice).filter{it.isNotBlank()}.joinToString("\n"))
    }
    var rows by mutableStateOf(emptyList<MiniScanBlock>())
    var focus by mutableStateOf<String?>(null)
    var running by mutableStateOf(false)
    var started by mutableStateOf(false)
    var notice by mutableStateOf("")
    var networkChoice by mutableStateOf<TruckSystem?>(null)
    var parameterReport by mutableStateOf("")
    var preferred by mutableStateOf<CdpJ1939Route?>(null)
    var routes by mutableStateOf(emptyList<CdpJ1939Route>())
    private var repeatedSource:String?=null
    private var previousRows:List<MiniScanBlock> = emptyList()
    private var pendingTarget:String?=null
    private var freshAddressedPartial:MiniScanBlock?=null
    var showingPrevious by mutableStateOf(false)
        private set
    fun retainAsPrevious(note:String){
        failedTargets=""
        selectedView=selectedView?.copy(previous=true)
        if(rows.isNotEmpty()){showingPrevious=true;notice=note}
    }
    fun restorePreviousIfNoResponse(){
        val target=pendingTarget
        fun relevant(row:MiniScanBlock)=target==null || row.id==target || row.id.startsWith(target+"/")
        if(rows.any{relevant(it) && miniBlockPhase(it,false,false)==MiniBlockPhase.REFUSED})return
        if(rows.none{relevant(it)&&it.responded} && previousRows.any{relevant(it)&&it.responded}){
            // Retain the failed attempt's scope before restoring historical rows.
            val fresh=miniBlockBoard(rows,blockPlan,null,false,false,oldIds=oldIds)
            val check=miniReadAttention(fresh.items)
            failedTargets=when {
                check.warning -> "Важно · последнее чтение. "+check.summary
                check.gearboxQuestion -> "Последнее чтение КПП не подтверждено. Если стоит робот, проверьте связь с коробкой."
                else -> ""
            }
            rows=previousRows;showingPrevious=true;preferred=null
            blockPlan=previousPlan;oldIds=emptySet();currentId=null
        }
    }
    fun beginLine(row:MiniScanBlock,line:CdpJ1939Route):Boolean {
        if(showingPrevious || running || row.id!=focus || rows.singleOrNull{it.id==focus}!=row || row.repeatLine(routes)!=line)return false
        begin(null,false)
        oldIds=oldIds.filterNot{it.startsWith(line.name+"/")}.toSet()
        repeatedSource=row.id
        pendingTarget=line.name
        preferred=null
        rows=rows.map {
            if(it.id.startsWith(line.name+"/"))MiniScanBlock(it.id,it.title,emptyList(),false) else it
        }
        notice="Повторный опрос линии · "+line.label
        return true
    }
    fun begin(first:AddressedFaultProfile?,all:Boolean){
        parameterReport=""
        repeatedSource=null
        previousRows=rows
        previousPlan=blockPlan
        parametersOnly=false
        page.intValue=0
        filterState.value=MiniBlockFilter.ALL
        gearbox.value=MiniGearbox.UNKNOWN
        failedTargets=""
        currentId=first?.name
        blockPlan=first?.let{listOf(it.name to it.screenName)}.orEmpty()
        oldIds=if(all)emptySet() else rows.map{it.id}.filterNot{it==first?.name}.toSet()
        freshAddressedPartial=null
        pendingTarget=if(all)null else first?.name
        showingPrevious=false
        rows=if(all)emptyList() else rows.filterNot{it.id==first?.name}
        started=true
        running=true
        notice=first?.let{"Читаем · "+it.screenName} ?: "Ищем блоки…"
    }
    /** A single Scania retry has its own pending target. Unrelated previously
     * responding ECUs must not prevent restoration of that target's old list
     * if it gives no new ECU response. Existing historical banner and gates
     * classify the restored result; fresh partial or empty lists stay current. */
    fun beginScania(address:String?){
        require(address==null || ScaniaS6.acceptsAddress(address))
        begin(null,address==null)
        blockPlan=miniScaniaPlan().filter{it.first!="S6_21" && (address==null || it.first=="S6_"+address)}
        currentId=blockPlan.firstOrNull()?.first
        if(address!=null){
            val target="S6_"+address
            pendingTarget=target
            oldIds=oldIds-target
            rows=rows.filterNot{it.id==target}+MiniScanBlock(target,"ЭБУ "+address,emptyList(),false)
            notice="Читаем · "+(miniEquipment(target)?.name ?: "ЭБУ "+address)
        }
    }

    fun parameterOrigin(system:TruckSystem?,route:CdpJ1939Route):String? {
        if(showingPrevious)return null
        val row=rows.singleOrNull{it.id==focus && it.networkSystem==system} ?: return null
        if(row.parameterRoute(routes)!=route)return null
        val source=row.id.substringAfter('/')
        val address=source.toIntOrNull() ?: return null
        if(address !in 0..253 || miniScanSystem(address)!=system)return null
        return "HD_ORIGIN_"+route.name+"_SA_"+source
    }

    fun updateNetwork(incoming:List<MiniScanBlock>,note:String){
        if(!running)return
        // IDs include the complete route and the ECU source address.
        val next=incoming.associateBy{it.id}
        oldIds=oldIds-next.keys
        rows=rows.filterNot{it.id in next}+next.values
        notice=note
    }

    fun updateScania(row:MiniScanBlock,note:String){
        if(!running || !row.id.startsWith("S6_") || !ScaniaS6.acceptsAddress(row.id.removePrefix("S6_")))return
        rows=rows.filterNot{it.id==row.id}+row
        currentId=row.id
        val role=miniEquipment(row.id)
        notice=if(role==null)note else note.replace("ЭБУ "+row.id.removePrefix("S6_"),role.name+" · "+role.mark)
    }

    /** The caller must supply the exact current operation (including a batch's current block). */
    fun updateAddressed(profile:AddressedFaultProfile,row:MiniScanBlock,note:String):Boolean {
        if(!running || !profile.canReadList || row.id!=profile.name || row.title!=profile.screenName ||
            !row.responded || row.codes.isEmpty() || row.complete || row.refused || row.linkOnly ||
            row.networkSystem!=null || row.activeResult!=null || row.storedResult!=null ||
            row.faultSpns.isNotEmpty() || row.oemReference!=null || row.readNote!=null)return false
        rows=rows.filterNot{it.id==row.id}+row
        freshAddressedPartial=row
        notice=note
        return true
    }

    fun beginParameters(){
        parametersOnly=true
        parameterReport=""
        running=true
        notice="Читаем параметры машины…"
    }

    // One network snapshot cannot replace a full vehicle scan.
    fun acceptParameters(reply:MiniBenchResult,label:String){
        parameterReport=label+reply.message
        notice=when {
            reply.transportIssue -> "Связь прервана. Проверьте адаптер."
            reply.journalIssue -> "Не удалось сохранить журнал полностью."
            reply.outcome!=MiniBenchOutcome.SPP_CONNECTED -> "Опрос параметров не завершён."
            else -> ""
        }
    }

    fun accept(reply:MiniBenchResult,profile:AddressedFaultProfile?){
        val repeated=repeatedSource
        repeatedSource=null
        if(profile==null && repeated==null)observeRoute(reply)
        // The socket timeout or an outer exception can return no final rows
        // after a valid early response was already delivered on the current
        // epoch. Do not overwrite that evidence with a synthetic no-response
        // placeholder. Only the exact fresh partial of this addressed read
        // qualifies, and only for an explicitly failed/cancelled empty result.
        val fresh=freshAddressedPartial
        freshAddressedPartial=null
        val incoming=reply.blocks.ifEmpty{
            when {
                profile==null -> emptyList()
                running && !reply.addressedCleanRefusal &&
                    reply.outcome in setOf(MiniBenchOutcome.FAILED,MiniBenchOutcome.CANCELLED) &&
                    fresh!=null && fresh.id==profile.name && rows.singleOrNull{it.id==profile.name}==fresh -> listOf(fresh)
                else -> listOf(MiniScanBlock(profile.name,profile.screenName,emptyList(),false))
            }
        }
        oldIds=oldIds-incoming.map{it.id}.toSet()
        rows=rows.filterNot{old->incoming.any{it.id==old.id}}+incoming.map{
            if(reply.transportIssue)it.interruptedList() else it
        }
        if(reply.transportIssue && profile==null)rows=rows.map{
            if(it.id !in oldIds && it.activeResult!=null)it.interruptedList() else it
        }
        if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED && !reply.addressedCleanRefusal)restorePreviousIfNoResponse()
        notice=when{
            showingPrevious -> "Новый опрос не дал ответа. Показаны сохранённые результаты предыдущего чтения; причина в журнале."
            reply.transportIssue -> "Связь прервана. Проверьте адаптер."
            reply.journalIssue -> "Не удалось сохранить журнал полностью."
            reply.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA -> "Адаптер ответил, но данных ЭБУ нет. Это не ноль ошибок. Причина в журнале."
            repeated!=null && rows.none{it.id==repeated && it.responded} ->
                "Выбранный блок не ответил при повторном опросе линии."
            incoming.isEmpty() && rows.isNotEmpty() ->
                "Опрос прерван. Показаны сохранённые результаты."
            incoming.isEmpty() -> "Нет ответов от блоков. Проверьте подключение."
            reply.outcome!=MiniBenchOutcome.SPP_CONNECTED && !reply.addressedCleanRefusal && rows.any{it.responded} ->
                "Частичный результат: ответы блоков получены, но опрос завершён не полностью. Причины по линиям сохранены в журнале."
            reply.outcome!=MiniBenchOutcome.SPP_CONNECTED && !reply.addressedCleanRefusal -> "Чтение не завершено. Проверьте журнал и подключение."
            else -> ""
        }
    }
}

@Composable
internal fun MiniCableSettings(truck:MiniSelectedRead,scan:MiniScanState,close:()->Unit){
    var choices by remember(truck,scan){mutableStateOf(scan.routes)}
    AlertDialog(onDismissRequest=close,title={Text("Подключение автомобиля")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(truck.label,fontWeight=FontWeight.Bold)
            Text("Только для текущей машины и адаптера. Выберите варианты, подтверждённые документацией машины и кабеля. При сомнениях отмените настройку.")
            cdpNetworkNote(truck.make,truck.model,truck.year)?.let{Text(it)}
            CdpJ1939Route.entries.forEach{route->
                WorkshopCheck(route.label,route in choices){value->
                    choices=if(value)choices+route else choices-route
                }
            }
        }
    },confirmButton={Button(onClick={
        scan.preferred=null
        scan.routes=choices
        scan.parameterReport=""
        scan.notice=""
        scan.clearDisplaySession()
        scan.blockPlan=emptyList()
        scan.oldIds=emptySet()
        scan.rows=emptyList()
        scan.focus=null
        scan.started=false
        close()
    }){Text("Сохранить")}},dismissButton={TextButton(onClick=close){Text("Отмена")}})
}

@Composable
private fun MiniBlockPicker(vehicle:MiniSelectedRead,enabled:Boolean,close:()->Unit,
                             submit:(MiniBlockChoice)->Unit) {
    val choices=remember(vehicle){vehicle.clientBlocks()}
    var selected by remember(vehicle){mutableStateOf<MiniBlockChoice?>(null)}
    val choice=selected
    AlertDialog(onDismissRequest=close,title={Text(choice?.profile?.screenName ?: "Выберите блок")},
        text={
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(vehicle.label,fontWeight=FontWeight.Bold)
                if(choice==null){
                    Text("Выберите систему. Состав машины уточняется при чтении.")
                    choices.forEach { item->
                        val profile=item.profile
                        OutlinedButton(onClick={selected=item},modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.fillMaxWidth()){
                                Text(profile?.screenName ?: item.title)
                                Text(when {
                                    profile?.canReadList==true -> "Чтение ошибок"
                                    else -> "Только проверка связи"
                                },style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }else{
                    Text(if(choice.profile?.canReadList==true)"Будут запрошены ошибки только этого блока."
                        else "Проверим только связь. Список ошибок не запрашивается.")
                    Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton={
            if(choice!=null)Button(enabled=enabled,onClick={submit(choice)}){Text(choice.action)}
        },
        dismissButton={TextButton(onClick={if(choice==null)close() else selected=null}){
            Text(if(choice==null)"Закрыть" else "К списку")
        }})
}

@Composable
internal fun MiniMachineOptions(vehicle:MiniSelectedRead,enabled:Boolean,onBlock:(MiniBlockChoice)->Unit){
    if(vehicle.addressedProfiles().isEmpty())return
    var selecting by remember(vehicle){mutableStateOf(false)}
    OutlinedButton(onClick={selecting=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Выбрать блок")
    }
    if(selecting)MiniBlockPicker(vehicle,enabled,{selecting=false}){choice->
        selecting=false
        onBlock(choice)
    }
}

@Composable
internal fun MiniTechnicalInfo(vehicle:MiniSelectedRead,enabled:Boolean){
    var info by remember(vehicle){mutableStateOf(false)}
    val details=MiniConnectionYears.describe(vehicle)
    if(details!=null){
        TextButton(onClick={info=!info},enabled=enabled){Text(if(info)"Скрыть сведения" else "Сведения о подключении")}
        if(info)Text(details,style=MaterialTheme.typography.bodySmall)
    }
    MiniCanGuideButton(vehicle,enabled)
}

@Composable
internal fun MiniHdNetworkDialog(truck:MiniSelectedRead,scan:MiniScanState,ready:Boolean,
                                submit:(MiniHdRequest)->Unit){
    val scope=scan.networkChoice ?: return
    val vehicle=truck.forSystem(scope)
    val focus=scan.rows.singleOrNull{it.id==scan.focus && it.networkSystem==scope}
    val suggestions=MiniHdReadGuide.forRespondingNetwork(vehicle,focus?.faultSpns.orEmpty())
    if(suggestions.isEmpty())return
    var group by remember(vehicle,focus){mutableStateOf(suggestions.first{!it.group.pairedSeries}.group)}
    var pairedConfirmed by remember(vehicle,focus,group){mutableStateOf(false)}

    val route=focus?.parameterRoute(scan.routes) ?: return
    val close={scan.networkChoice=null}
    AlertDialog(onDismissRequest=close,title={Text("Параметры машины")},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(vehicle.label,fontWeight=FontWeight.Bold)
            Text("Mini запросит стандартные параметры по сети выбранного блока. Поддержка каждого поля зависит от ответов ЭБУ. Список ошибок останется от предыдущего чтения машины.")
            suggestions.forEach{item->
                OutlinedButton(onClick={group=item.group},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.fillMaxWidth()){
                        Text((if(group==item.group)"✓ " else "")+item.group.title)
                        if(item.matching.isNotEmpty())Text("Связано с ошибкой · SPN "+item.matching.sorted().joinToString())
                    }
                }
            }
            if(group.pairedSeries){
                Text("До 5 циклов, по два последовательных запроса топлива и воздуха. Пауза 1 с между циклами. Одна подтверждённая линия; только одинаковый устойчивый набор адресов из DM1. Это не одновременные измерения.")
                Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=pairedConfirmed,onCheckedChange={pairedConfirmed=it})
                    Text("Подтверждаю серию до 10 запросов")
                }
            }
            if(!ready)Text("Сначала подключите Autocom.")
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        }},
        confirmButton={Button(enabled=ready && (!group.pairedSeries || pairedConfirmed),onClick={
            close()
            submit(MiniHdRequest(vehicle,group,route))
        }){Text("Читать параметры")}},
        dismissButton={TextButton(onClick=close){Text("Отмена")}})
}

@Composable
private fun MiniCanGuideButton(vehicle:MiniSelectedRead,enabled:Boolean){
    var open by remember(vehicle){mutableStateOf(false)}
    TextButton(enabled=enabled,onClick={open=true}){Text("Справочник CAN по годам")}
    if(!open)return
    val context=androidx.compose.ui.platform.LocalContext.current.applicationContext
    val rows by produceState<List<MiniCanGuide.Entry>?>(null,context){
        value=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){
            try {
                context.assets.open("mini-can-guide.tsv").bufferedReader().useLines{MiniCanGuide.parse(it)}
            }catch(_:java.io.IOException){emptyList()}
            catch(_:IllegalArgumentException){emptyList()}
        }
    }
    val model=if(MiniReadModels.span(vehicle)!=null)vehicle.model.substringBefore(" · ") else vehicle.model
    var diagnostic by remember(vehicle){mutableStateOf(false)}
    val groups=remember(rows,vehicle,diagnostic){
        val visible=rows.orEmpty().filter{!diagnostic || it.diagnostic}
        MiniCanGuide.group(visible,vehicle.make,model,vehicle.year)
    }
    var more by remember(vehicle){mutableStateOf(false)}
    val others=setOf(MiniCanGuide.Section.OTHER_YEAR,MiniCanGuide.Section.OTHER_MODEL)
    AlertDialog(onDismissRequest={open=false},title={Text(vehicle.make+" "+model+" · "+vehicle.year)},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("Сведения о разъёмах. Сверьте исполнение машины. Точки телематики и FMS не подтверждают чтение ошибок через OBD.")
            FilterChip(selected=diagnostic,onClick={diagnostic=!diagnostic},
                label={Text("Только диагностика и J1939 Mini")})
            when {
                rows==null -> Text("Загрузка…")
                rows.isNullOrEmpty() -> Text("Не удалось открыть справочник.")
                diagnostic && groups.keys.all{it in others} -> Text("Нет выделенных диагностических записей. Снимите фильтр для просмотра всех точек.")
                groups.keys.all{it in others} -> Text("Для выбранной модели и года сведений нет.")
            }
            MiniCanGuide.Section.values().forEach { section ->
                val entries=groups[section].orEmpty()
                if(entries.isNotEmpty() && (more || section !in others)){
                    Text(section.title,fontWeight=FontWeight.Bold)
                    entries.forEach{item->
                        Text(item.title, fontWeight=FontWeight.Medium)
                        Text(item.description(),style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            if(groups.keys.any{it in others}){
                TextButton(onClick={more=!more}){Text(if(more)"Скрыть другие варианты" else "Другие годы и модели марки")}
            }
            Text("Выборка Mini · VehiclesDB 2026.11.11 · vehiclesdb.com · CC BY 4.0 · creativecommons.org/licenses/by/4.0/",style=MaterialTheme.typography.bodySmall)
        }},confirmButton={TextButton(onClick={open=false}){Text("Закрыть")}})
}

@Composable
internal fun MiniVariantDialog(choice:MiniVariantChoice,enabled:Boolean,close:()->Unit,confirm:()->Unit){
    AlertDialog(onDismissRequest=close,title={Text("Это ваша комплектация?")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text(choice.description,fontWeight=FontWeight.Bold)
            Text("Если комплектация отличается или вы не уверены, вернитесь к выбору машины.")
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        }
    },confirmButton={Button(onClick=confirm,enabled=enabled){Text("Да, читать машину")}},
        dismissButton={TextButton(onClick=close){Text("Вернуться к выбору")}})
}


@Composable
internal fun MiniNetworkPreference(systems:List<TruckSystem>,value:TruckSystem?,enabled:Boolean,choose:(TruckSystem?)->Unit){
    if(systems.size<2 && value==null)return
    var open by remember(systems){mutableStateOf(false)}
    TextButton(onClick={open=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text(value?.let{"Показать сначала · "+it.title} ?: "Порядок блоков")
    }
    if(open)AlertDialog(onDismissRequest={open=false},title={Text("Показать сначала")},
        text={Column(Modifier.verticalScroll(rememberScrollState())){
            Text("Остальные блоки останутся в списке. Повторное чтение не требуется.")
            systems.forEach{item->
                TextButton(enabled=enabled,onClick={open=false;choose(item)},modifier=Modifier.fillMaxWidth()){
                    Text(item.title)
                }
            }
        }},
        confirmButton={TextButton(enabled=enabled,onClick={open=false;choose(null)}){Text("Все системы")}},
        dismissButton={TextButton(onClick={open=false}){Text("Закрыть")}})
}
