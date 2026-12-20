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
internal fun MiniScanPanel(rows:List<MiniScanBlock>,profiles:List<AddressedFaultProfile>,
    focus:String?,started:Boolean,busy:Boolean,enabled:Boolean,notice:String,
    select:(String?)->Unit,read:(AddressedFaultProfile?)->Unit,cancel:()->Unit){
    val row=rows.firstOrNull{it.id==focus}
    val target=profiles.firstOrNull{it.name==focus}
    if(focus!=null) {
        Text(row?.title ?: target?.screenName.orEmpty(),style=MaterialTheme.typography.headlineSmall)
        if(row!=null)Text(row.summary,fontWeight=FontWeight.Bold)
    }
    if(busy){
        LinearProgressIndicator(Modifier.fillMaxWidth())
        Text(notice)
        OutlinedButton(onClick=cancel,modifier=Modifier.fillMaxWidth()){Text("Остановить чтение")}
    } else {
        if(focus==null || target!=null){
            Button(onClick={read(target)},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=54.dp)){
                Text(when{target==null -> "Читать машину"
                    target.canReadList -> "Читать блок"
                    else -> "Проверить связь"})
            }
            if(target!=null && !target.canReadList)Text("Чтение ошибок пока недоступно.")
        }else Text("Этот блок читается только вместе с машиной.")
        if(notice.isNotBlank())Text(notice,color=MaterialTheme.colorScheme.error)
    }
    if(focus!=null){
        row?.codes?.forEach{code->
            OutlinedCard(Modifier.fillMaxWidth()){Text(code,Modifier.padding(16.dp))}
        }
        return
    }
    @Composable fun item(id:String,title:String,subtitle:String,warning:Boolean=false){
        OutlinedCard(onClick={select(id)},enabled=!busy,modifier=Modifier.fillMaxWidth()){
            Row(Modifier.fillMaxWidth().padding(16.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Column(Modifier.weight(1f)){
                    Text(title,style=MaterialTheme.typography.titleMedium)
                    Text(subtitle,color=if(warning)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text("›",style=MaterialTheme.typography.titleLarge)
            }
        }
    }
    val answered=rows.filter{it.responded}.sortedByDescending{it.codes.size}
    if(answered.isNotEmpty()){
        Text("Ответили · ${answered.size}",style=MaterialTheme.typography.titleMedium)
        answered.forEachIndexed{index,block->
            val title=if(answered.count{it.title==block.title}>1)block.title+" · №"+(index+1) else block.title
            item(block.id,title,block.summary,block.codes.isNotEmpty())
        }
    }
    val failed=rows.filterNot{it.responded}
    if(failed.isNotEmpty()){
        Text("Не удалось прочитать",style=MaterialTheme.typography.titleMedium)
        failed.forEach{item(it.id,it.title,it.summary,true)}
    }
    val pending=profiles.filter{profile->profile.canReadList && rows.none{it.id==profile.name}}
    if(pending.isNotEmpty()){
        Text(if(started)"Ещё не проверены" else "Выберите отдельный блок",style=MaterialTheme.typography.titleMedium)
        pending.forEach{item(it.name,it.screenName,if(it.canReadList)"Читать блок" else "Только проверка связи")}
    }
}

internal class MiniScanState {
    var rows by mutableStateOf(emptyList<MiniScanBlock>())
    var focus by mutableStateOf<String?>(null)
    var running by mutableStateOf(false)
    var started by mutableStateOf(false)
    var notice by mutableStateOf("")
    var confirm by mutableStateOf(false)
    var target by mutableStateOf<AddressedFaultProfile?>(null)
    var routes by mutableStateOf(emptyList<CdpJ1939Route>())
    fun begin(first:AddressedFaultProfile?,all:Boolean){
        rows=if(all)emptyList() else rows.filterNot{it.id==first?.name}
        started=true
        running=true
        notice=first?.let{"Читаем · "+it.screenName} ?: "Ищем блоки…"
    }
    fun accept(reply:MiniBenchResult,profile:AddressedFaultProfile?){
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
internal fun MiniScanConfirm(truck:MiniSelectedRead,scan:MiniScanState,start:()->Unit){
    val target=scan.target
    val count=truck.addressedProfiles().count{it.canReadList}
    val network=target==null && count==0
    var checked by remember{mutableStateOf(false)}
    if(network && scan.routes.isEmpty()){
        LaunchedEffect(scan){
            scan.confirm=false
            scan.notice="Для этой машины подключение пока не подтверждено. Чтение не началось."
        }
        return
    }
    val title=when{
        target==null -> "Читать машину"
        target.canReadList -> "Читать блок"
        else -> "Проверить связь"
    }
    AlertDialog(onDismissRequest={scan.confirm=false},title={Text(title)},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(truck.label,fontWeight=FontWeight.Bold)
            Text(target?.screenName ?: if(network)"Покажем блоки, которые ответят." else "Доступно блоков для чтения · $count")
            Text("Ошибки не стираются. Машина неподвижна, стояночный тормоз включён, двигатель выключен. Зажигание по инструкции. Другие сканеры отключены.")
            WorkshopCheck("Машина и подключение проверены",checked){checked=it}
        }
    },confirmButton={Button(onClick=start,enabled=checked && (!network || scan.routes.isNotEmpty())){Text("Начать")}},
        dismissButton={TextButton(onClick={scan.confirm=false}){Text("Отмена")}})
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
        scan.routes=choices
        scan.notice=""
        scan.rows=emptyList()
        scan.focus=null
        scan.started=false
        close()
    }){Text("Сохранить")}},dismissButton={TextButton(onClick=close){Text("Отмена")}})
}
