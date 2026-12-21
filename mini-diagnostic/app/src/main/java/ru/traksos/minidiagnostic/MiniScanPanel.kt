package ru.traksos.minidiagnostic

import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniScanPanel(rows:List<MiniScanBlock>,available:List<AddressedFaultProfile>,
    focus:String?,started:Boolean,busy:Boolean,enabled:Boolean,notice:String,
    select:(String?)->Unit,read:(AddressedFaultProfile?)->Unit,cancel:()->Unit){
    val profiles=available.filter{it.canReadList}
    val row=rows.firstOrNull{it.id==focus}
    val target=available.firstOrNull{it.name==focus}
    if(focus!=null) {
        Text(row?.title ?: target?.screenName.orEmpty(),style=MaterialTheme.typography.headlineSmall)
        if(row!=null)Text(row.summary,fontWeight=FontWeight.Bold)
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
            Button(onClick={read(null)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                Text("Читать машину")
            }
        }
        if(notice.isNotBlank())Text(notice,color=MaterialTheme.colorScheme.error)
    }
    if(focus!=null){
        row?.codes?.forEach{code->
            OutlinedCard(Modifier.fillMaxWidth()){Text(code,Modifier.padding(16.dp))}
        }
        if(!busy && target!=null){
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={read(target)},enabled=enabled,modifier=Modifier.fillMaxWidth()){
                Text(if(target.canReadList)"Читать блок" else "Проверить связь")
            }
        }
        return
    }
    @Composable fun item(id:String,title:String,subtitle:String,codes:List<String> = emptyList(),warning:Boolean=false){
        OutlinedCard(onClick={select(id)},enabled=!busy,modifier=Modifier.fillMaxWidth()){
            Row(Modifier.fillMaxWidth().padding(16.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Column(Modifier.weight(1f)){
                    Text(title,style=MaterialTheme.typography.titleMedium)
                    Text(subtitle,color=if(warning)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                    codes.take(3).forEach{code->Text(code.lineSequence().take(2).joinToString(" · "),style=MaterialTheme.typography.bodyMedium)}
                    if(codes.size>3)Text("Все ошибки (${codes.size})",color=MaterialTheme.colorScheme.primary)
                }
                Text("›",style=MaterialTheme.typography.titleLarge)
            }
        }
    }
    val answered=rows.filter{it.responded}.sortedByDescending{it.codes.size}
    if(answered.isNotEmpty()){
        Text("Ответили блоки · ${answered.size}",style=MaterialTheme.typography.titleMedium)
        if(answered.any{it.codes.isNotEmpty()})Text("Нажмите на блок, чтобы посмотреть ошибки.")
        answered.forEachIndexed{index,block->
            val title=if(answered.count{it.title==block.title}>1)block.title+" · №"+(index+1) else block.title
            item(block.id,title,block.summary,block.codes,block.codes.isNotEmpty())
        }
    }
    val failed=rows.filterNot{it.responded}
    if(failed.isNotEmpty()){
        Text("Не удалось прочитать",style=MaterialTheme.typography.titleMedium)
        failed.forEach{item(it.id,it.title,it.summary,warning=true)}
    }
    if(started && !busy){
        val pending=profiles.filter{profile->rows.none{it.id==profile.name}}
        if(pending.isNotEmpty())Text("Не проверены · "+pending.joinToString{it.screenName})
        Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick={read(null)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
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
    fun begin(first:AddressedFaultProfile?,all:Boolean){
        parameterReport=""
        rows=if(all)emptyList() else rows.filterNot{it.id==first?.name}
        started=true
        running=true
        notice=first?.let{"Читаем · "+it.screenName} ?: "Ищем блоки…"
    }
    fun accept(reply:MiniBenchResult,profile:AddressedFaultProfile?){
        if(profile==null)observeRoute(reply)
        val incoming=reply.blocks.ifEmpty{
            if(profile==null)emptyList() else listOf(MiniScanBlock(profile.name,profile.screenName,emptyList(),false))
        }
        rows=rows.filterNot{old->incoming.any{it.id==old.id}}+incoming.map{
            if(reply.transportIssue)it.copy(complete=false) else it
        }
        notice=when{
            reply.transportIssue -> "Связь прервана. Проверьте адаптер."
            reply.journalIssue -> "Не удалось сохранить журнал полностью."
            incoming.isEmpty() -> "Нет ответов от блоков. Проверьте подключение."
            reply.outcome!=MiniBenchOutcome.SPP_CONNECTED && !reply.addressedCleanRefusal -> "Чтение не завершено. Проверьте подключение."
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
            Text("Опрос всех линий CAN",fontWeight=FontWeight.Bold)
            Text("Только если все три пары 6/14, 3/11 и 11/12 подключены к J1939 на одинаковой скорости. При разных скоростях отметьте варианты ниже вручную.")
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                for(rate in listOf(250,500)){
                    OutlinedButton(onClick={
                        choices=CdpJ1939Route.entries.filter{it.kbps==rate}
                    }){Text("Все 3 · $rate")}
                }
            }
            Text("После сохранения «Читать машину» опросит выбранные линии по очереди. Активный опрос, без автоопределения скорости.")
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
internal fun MiniBlockPicker(vehicle:MiniSelectedRead,enabled:Boolean,close:()->Unit,
                             network:(TruckSystem)->Unit,submit:(MiniBlockChoice)->Unit) {
    val choices=remember(vehicle){vehicle.blockChoices()}
    var selected by remember(vehicle){mutableStateOf<MiniBlockChoice?>(null)}
    val choice=selected
    AlertDialog(onDismissRequest=close,title={Text(choice?.title ?: "Выберите блок")},
        text={
            Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(vehicle.label,fontWeight=FontWeight.Bold)
                if(choice==null){
                    Text("Выберите систему. Состав машины уточняется при чтении.")
                    choices.forEach { item->
                        val profile=item.profile
                        OutlinedButton(onClick={selected=item},modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.fillMaxWidth()){
                                Text(item.title)
                                if(profile==null)MiniOemBlockLabels.hint(vehicle.make,item.system)?.takeIf{it.isNotBlank()}?.let{
                                    Text(it,style=MaterialTheme.typography.bodySmall)
                                }
                                Text(when {
                                    profile==null -> if(vehicle.addressedProfiles().isEmpty() && MiniHdReadGuide.suggest(vehicle.forSystem(item.system)).isNotEmpty())
                                        "Параметры по сети J1939" else "Нет адресного чтения"
                                    profile.canReadList -> "Чтение ошибок"
                                    else -> "Только проверка связи"
                                },style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }else if(choice.profile==null){
                    Text("Для этой системы нет подтверждённого адресного профиля.")
                    if(vehicle.addressedProfiles().isEmpty() && MiniHdReadGuide.suggest(vehicle.forSystem(choice.system)).isNotEmpty()){
                        Text("Можно опросить всю сеть J1939 и запросить параметры этой системы. Источник каждого ответа определяется отдельно.")
                        Button(onClick={network(choice.system)},enabled=enabled){Text("Ошибки и параметры сети")}
                    }else Text("Для общего опроса вернитесь к кнопке «Читать машину».")
                }else{
                    Text(if(choice.profile.canReadList)"Будут запрошены ошибки только этого блока."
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
internal fun MiniMachineOptions(vehicle:MiniSelectedRead,scan:MiniScanState,enabled:Boolean,
                               adapterReady:Boolean,onBlock:(MiniBlockChoice)->Unit){
    var selecting by remember(vehicle,scan){mutableStateOf(false)}
    var connecting by remember(vehicle,scan){mutableStateOf(false)}
    val readable=vehicle.addressedProfiles().count{it.canReadList}
    if(readable>0){
        Text("Адресное чтение ошибок · блоков $readable")
    }else{
        Text(if(scan.routes.isEmpty())"Для общего опроса нужно подтвердить подключение машины."
            else "Опрос CAN · линий "+scan.routes.distinctBy{it.pins}.size+" · "+scan.routes.joinToString(" → "){it.label})
        if(adapterReady && scan.routes.isEmpty()){
            MiniDocumentedRoute.offer(vehicle)?.let { option ->
                Text(option.variant,fontWeight=FontWeight.Bold)
                Text("Только штатный OBD13 на 16 контактов, CDP+ напрямую без переходника. Общий опрос J1939 · "+option.line.label)
                OutlinedButton(enabled=enabled,onClick={scan.useDocumentedRoute(vehicle,option)}){
                    Text("У меня такая комплектация и подключение")
                }
            }
        }
        if(adapterReady)TextButton(onClick={connecting=true},enabled=enabled){
            Text(if(scan.routes.isEmpty())"Настроить подключение машины" else "Изменить подключение машины")
        }
    }
    OutlinedButton(onClick={selecting=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Выбрать блок")
    }
    if(selecting)MiniBlockPicker(vehicle,enabled,{selecting=false},{selecting=false;scan.networkChoice=it}){choice->
        selecting=false
        onBlock(choice)
    }
    if(connecting && adapterReady && enabled)MiniCableSettings(vehicle,scan){connecting=false}
}

@Composable
internal fun MiniHdNetworkDialog(truck:MiniSelectedRead,scan:MiniScanState,ready:Boolean,
                                submit:(MiniHdRequest)->Unit){
    val scope=scan.networkChoice ?: return
    val vehicle=truck.forSystem(scope)
    val focus=scan.rows.singleOrNull{it.id==scan.focus && it.networkSystem==scope}
    val suggestions=MiniHdReadGuide.suggest(vehicle,focus?.faultSpns.orEmpty())
    if(suggestions.isEmpty())return
    var group by remember(vehicle,focus){mutableStateOf(suggestions.first().group)}
    var cable by remember(scan){mutableStateOf(false)}
    var route by remember(scan.routes){mutableStateOf(scan.routes.singleOrNull())}
    val close={scan.networkChoice=null}
    if(cable){
        MiniCableSettings(truck,scan){cable=false}
        return
    }
    AlertDialog(onDismissRequest=close,title={Text("Ошибки и параметры сети")},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(vehicle.label,fontWeight=FontWeight.Bold)
            Text("Опрос всей сети J1939. Группы подобраны по данным Autocom для марки и системы. Поддержка зависит от комплектации.")
            suggestions.forEach{item->
                OutlinedButton(onClick={group=item.group},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.fillMaxWidth()){
                        Text((if(group==item.group)"✓ " else "")+item.group.title)
                        if(item.matching.isNotEmpty())Text("Связано с ошибкой · SPN "+item.matching.sorted().joinToString())
                    }
                }
            }
            if(!ready)Text("Сначала подключите Autocom.")
            else if(scan.routes.isEmpty()){
                TextButton(onClick={cable=true}){Text("Настроить подключение машины")}
            }else{
                Text("Подтверждённая линия для этого опроса")
                scan.routes.forEach{line->
                    OutlinedButton(onClick={route=line}){Text((if(route==line)"✓ " else "")+line.label)}
                }
            }
            Text(miniReadSafety,style=MaterialTheme.typography.bodySmall)
        }},
        confirmButton={Button(enabled=ready && route!=null,onClick={
            val selected=route ?: return@Button
            close()
            submit(MiniHdRequest(vehicle,group,selected))
        }){Text("Читать сеть J1939")}},
        dismissButton={TextButton(onClick=close){Text("Отмена")}})
}
