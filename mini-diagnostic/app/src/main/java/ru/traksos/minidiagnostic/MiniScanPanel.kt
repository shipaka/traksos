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

    var info by remember(vehicle){mutableStateOf(false)}
    val details=MiniConnectionYears.describe(vehicle)
    if(details!=null){
        TextButton(onClick={info=!info},enabled=enabled){Text(if(info)"Скрыть сведения" else "Сведения о подключении")}
        if(info)Text(details,style=MaterialTheme.typography.bodySmall)
    }
    MiniCanGuideButton(vehicle,enabled)
    if(adapterReady && scan.routes.isEmpty() && MiniDocumentedRoute.offer(vehicle)!=null){
        Text("При запуске чтения уточните комплектацию.")
    }
    OutlinedButton(onClick={selecting=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Выбрать блок")
    }
    if(selecting)MiniBlockPicker(vehicle,enabled,{selecting=false},{selecting=false;scan.networkChoice=it}){choice->
        selecting=false
        onBlock(choice)
    }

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
