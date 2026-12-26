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
    generalAllowed:Boolean=true,parametersAvailable:Boolean=false,showingPrevious:Boolean=false){
    if(showingPrevious)Text("Предыдущее чтение · данные не обновлены",fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.onSurfaceVariant)
    val profiles=available.filter{it.canReadList}
    val row=rows.firstOrNull{it.id==focus}
    val target=available.firstOrNull{it.name==focus}
    if(focus!=null) {
        Text(row?.displayTitle(rows) ?: target?.screenName.orEmpty(),style=MaterialTheme.typography.headlineSmall)
        if(row!=null){
            Text(row.readSourceLabel(),style=MaterialTheme.typography.bodySmall)
            Text(row.summary,fontWeight=FontWeight.Bold)
        }
    }
    if(busy){
        if(focus==null && profiles.size>1){
            Text("Проверено ${rows.size} из ${profiles.size}")
        }
        LinearProgressIndicator(Modifier.fillMaxWidth())
        Text(notice)
        OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
    } else {
        if(focus==null && !started){
            if(enabled)Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            Button(onClick={read(null)},enabled=enabled && generalAllowed,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                Text("Читать машину")
            }
        }
        if(notice.isNotBlank())Text(notice,color=MaterialTheme.colorScheme.error)
    }
    if(focus!=null){
        row?.codes?.forEach{code->
            OutlinedCard(Modifier.fillMaxWidth()){
                val ambiguous=MiniScaniaFaultReference.ambiguous(row.oemReference,code)
                Column(Modifier.fillMaxWidth().padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    if(ambiguous)Surface(color=MaterialTheme.colorScheme.error,contentColor=MaterialTheme.colorScheme.onError,
                        modifier=Modifier.fillMaxWidth(),shape=MaterialTheme.shapes.small){
                        Text(MiniScaniaFaultReference.ambiguityTitle,Modifier.padding(8.dp),fontWeight=FontWeight.Bold)
                    }
                    val display=miniOemCodeDisplay(code,row.oemReference)
                    Text(if(ambiguous)display.lines().filterNot{it==MiniScaniaFaultReference.ambiguityTitle}.joinToString("\n") else display)
                }
            }
        }
        if(!busy && target!=null){
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={read(target)},enabled=enabled,modifier=Modifier.fillMaxWidth()){
                Text(if(target.canReadList)"Читать блок" else "Проверить связь")
            }
        }
        if(!busy){
            OutlinedButton(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Удалить ошибки")}
            if(!parametersAvailable)OutlinedButton(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Параметры")}
            Text("Серые функции для этого блока пока не подключены.",style=MaterialTheme.typography.bodySmall)
        }
        return
    }
    @Composable fun item(block:MiniScanBlock,warning:Boolean=false){
        val id=block.id
        val title=block.displayTitle(rows)
        val subtitle=block.summary
        val codes=block.codes
        OutlinedCard(onClick={select(id)},enabled=!busy,modifier=Modifier.fillMaxWidth()){
            Row(Modifier.fillMaxWidth().padding(16.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Column(Modifier.weight(1f)){
                    Text(title,style=MaterialTheme.typography.titleMedium)
                    Text(block.readSourceLabel(),style=MaterialTheme.typography.labelSmall)
                    Text(subtitle,color=if(warning)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                    codes.take(3).forEach{code->
                        val ambiguous=MiniScaniaFaultReference.ambiguous(block.oemReference,code)
                        Text(miniOemCodeDisplay(code,block.oemReference).lineSequence().take(2).joinToString(" · "),
                            style=MaterialTheme.typography.bodyMedium,
                            color=if(ambiguous)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                            fontWeight=if(ambiguous)FontWeight.Bold else FontWeight.Normal)
                    }
                    if(codes.drop(3).any{MiniScaniaFaultReference.ambiguous(block.oemReference,it)})
                        Text(MiniScaniaFaultReference.ambiguityTitle,color=MaterialTheme.colorScheme.error,fontWeight=FontWeight.Bold)
                    if(codes.size>3)Text("Все ошибки (${codes.size})",color=MaterialTheme.colorScheme.primary)
                }
                Text("›",style=MaterialTheme.typography.titleLarge)
            }
        }
    }
    if(started && !busy && rows.isNotEmpty())Text(miniScanSummary(rows,profiles),fontWeight=FontWeight.Bold)
    val answered=rows.orderedAnswers(interest)
    if(interest!=null && started && !busy){
        val count=answered.count{it.matchesInterest(interest)}
        Text(if(count==0)interest.title+" · среди ответов система не определена. Состояние неизвестно."
            else interest.title+" · ответили блоки · "+count,fontWeight=FontWeight.Bold)
    }
    if(answered.isNotEmpty()){
        Text("Ответили блоки · ${answered.size}",style=MaterialTheme.typography.titleMedium)
        if(answered.any{it.codes.isNotEmpty()})Text("Нажмите на блок, чтобы посмотреть ошибки.")
        miniReadGroups(answered).forEach{(group,blocks)->
            Text("$group · ${blocks.size}",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
            blocks.forEach{block->item(block,block.codes.isNotEmpty() || (!block.listRead && !block.linkOnly))}
        }
    }
    val failed=rows.filterNot{it.responded}
    if(failed.isNotEmpty() && !busy){
        Text("Не удалось прочитать",style=MaterialTheme.typography.titleMedium)
        miniReadGroups(failed).forEach{(group,blocks)->
            Text("$group · ${blocks.size}",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
            blocks.forEach{item(it,warning=true)}
        }
    }
    if(started && !busy){
        Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick={read(null)},enabled=enabled && generalAllowed,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
            Text("Повторить чтение машины")
        }
    }
}

internal class MiniScanState {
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
    fun retainAsPrevious(note:String){if(rows.isNotEmpty()){showingPrevious=true;notice=note}}
    fun restorePreviousIfNoResponse(){
        val target=pendingTarget
        fun relevant(row:MiniScanBlock)=target==null || row.id==target || row.id.startsWith(target+"/")
        if(rows.none{relevant(it)&&it.responded} && previousRows.any{relevant(it)&&it.responded}){
            rows=previousRows;showingPrevious=true;preferred=null
        }
    }
    fun beginLine(row:MiniScanBlock,line:CdpJ1939Route):Boolean {
        if(showingPrevious || running || row.id!=focus || rows.singleOrNull{it.id==focus}!=row || row.repeatLine(routes)!=line)return false
        begin(null,false)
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
        freshAddressedPartial=null
        pendingTarget=first?.name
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
        if(address!=null){
            val target="S6_"+address
            pendingTarget=target
            rows=rows.filterNot{it.id==target}+MiniScanBlock(target,"ЭБУ "+address,emptyList(),false)
            notice="Читаем ЭБУ "+address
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
        rows=rows.filterNot{it.id in next}+next.values
        notice=note
    }

    fun updateScania(row:MiniScanBlock,note:String){
        if(!running || !row.id.startsWith("S6_") || !ScaniaS6.acceptsAddress(row.id.removePrefix("S6_")))return
        rows=rows.filterNot{it.id==row.id}+row
        notice=note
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
        rows=rows.filterNot{old->incoming.any{it.id==old.id}}+incoming.map{
            if(reply.transportIssue)it.copy(complete=false) else it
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
