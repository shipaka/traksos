package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun MiniGapDialog(kind:VehicleKind,initialRoute:AutocomRecordedRoute?=null,
    initialFormat:AutocomRecordedFormat=AutocomRecordedFormat.UNKNOWN,
    initialOrigin:MiniCaptureOrigin=MiniCaptureOrigin.UNKNOWN,hints:List<MiniGapHint> = emptyList(),
    onClose:()->Unit){
    val context=LocalContext.current
    val store=remember(context){MiniGapStore(context)}
    val scope=rememberCoroutineScope()
    var readState by remember{mutableStateOf<MiniGapReadState>(MiniGapReadState.Loading)}
    val rows=(readState as? MiniGapReadState.Ready)?.rows.orEmpty()
    val editable=readState.canEdit
    var page by remember{mutableIntStateOf(0)}
    var route by remember{mutableStateOf(initialRoute?.takeIf{it.kind==kind}?:AutocomRecordedRouter.routes(kind).last())}
    var format by remember{mutableStateOf(initialFormat.takeIf{it in AutocomRecordedRouter.formats(route)}?:AutocomRecordedFormat.UNKNOWN)}
    var origin by remember{mutableStateOf(initialOrigin)}
    var reason by remember{mutableStateOf(MiniGapReason.UNKNOWN_ECU)}
    var tokenKind by remember{mutableStateOf(MiniGapTokenKind.NONE)}
    var token by remember{mutableStateOf("")}
    var maker by remember{mutableStateOf("")}
    var part by remember{mutableStateOf("")}
    var hw by remember{mutableStateOf("")}
    var sw by remember{mutableStateOf("")}
    var syncKey by remember{mutableStateOf("")}
    var syncEnabled by remember{mutableStateOf(MiniResearchSync.enabled(context))}
    var pending by remember{mutableIntStateOf(MiniResearchSync.pending(context))}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    LaunchedEffect(store){busy=true;try{readState=withContext(Dispatchers.IO){store.read()}}finally{busy=false}}
    var pendingRemove by remember{mutableStateOf<MiniGapKey?>(null)}
    val normalized=MiniGapQueue.normalizeToken(tokenKind,token)
    val key=normalized?.let{MiniGapKey(kind,route,format,origin,reason,maker.trim(),part.trim(),hw.trim(),sw.trim(),tokenKind,it)}
    val valid=key?.let{MiniGapQueue.valid(it)}==true
    var batchConfirm by remember{mutableStateOf(false)}
    var batchSaved by remember{mutableStateOf(false)}
    var showSync by remember{mutableStateOf(false)}
    var hintPage by remember(route,format,origin){mutableIntStateOf(0)}
    val batchKeys=if(route==initialRoute&&format==initialFormat&&origin==initialOrigin)
        MiniGapQueue.batchKeys(kind,route,format,origin,hints) else emptyList()
    MiniScrollableDialog("Журнал неизвестных ответов",onClose,canClose=!busy,showConnection=true,spacing=6){
            Text(kind.title)
            Text(readState.summary(),color=if(readState==MiniGapReadState.Unavailable)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
            if(readState==MiniGapReadState.Unavailable){
                OutlinedButton(enabled=!busy,onClick={
                    busy=true
                    scope.launch{
                        try{readState=withContext(Dispatchers.IO){store.read()}}
                        finally{busy=false}
                    }
                },modifier=Modifier.fillMaxWidth()){Text("Повторить чтение журнала")}
            }
            Text("Отправка на сервер TrakSOS: "+(if(syncEnabled)"включена" else "выключена")+" · ожидают: "+pending)
            Text("При включении отправляются только поля исследовательского журнала, не весь трафик. Удаление на телефоне не удаляет серверную копию.")
            TextButton(onClick={showSync=!showSync},enabled=!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text(if(showSync)"Скрыть настройки отправки" else "Настройки отправки")
            }
            if(showSync){
            if(!syncEnabled){
                OutlinedTextField(syncKey,{if(it.length<=64)syncKey=it},label={Text("Ключ загрузки из админки")},singleLine=true,enabled=!busy,visualTransformation=androidx.compose.ui.text.input.PasswordVisualTransformation())
                OutlinedButton(enabled=editable&&!busy&&syncKey.length==64,onClick={
                    busy=true;scope.launch{try{
                        val ok=withContext(Dispatchers.IO){MiniResearchSync.enable(context,syncKey.trim())}
                        syncEnabled=MiniResearchSync.enabled(context);pending=MiniResearchSync.pending(context)
                        message=if(ok)"Отправка включена" else "Ключ, адрес API или очередь требуют проверки"
                        if(ok)syncKey=""
                    }finally{busy=false}}
                }){Text("Разрешаю передачу журнала на сервер")}
            }else OutlinedButton(enabled=!busy,onClick={MiniResearchSync.disable(context);syncEnabled=false}){Text("Приостановить отправку")}
            TextButton(onClick={MiniResearchSync.schedule(context);pending=MiniResearchSync.pending(context)},enabled=!busy){Text("Обновить статус синхронизации")}
            }
            Text("Отметьте проблему вручную. Не вводите VIN, госномер, серийный номер, персональные данные или весь HEX-ответ.")
            AutocomRecordedRouter.routes(kind).forEach{r->
                TextButton(onClick={route=r;format=AutocomRecordedFormat.UNKNOWN;tokenKind=MiniGapTokenKind.NONE;token=""},enabled=!busy){
                    Text((if(route==r)"✓ " else "")+r.title)
                }
            }
            AutocomRecordedRouter.formats(route).forEach{f->
                TextButton(onClick={format=f;tokenKind=MiniGapTokenKind.NONE;token=""},enabled=!busy){Text((if(format==f)"✓ " else "")+f.title)}
            }
            MiniCaptureOrigin.entries.forEach{o->TextButton(onClick={origin=o},enabled=!busy){Text((if(origin==o)"✓ " else "")+o.title)}}
            MiniGapReason.entries.forEach{r->TextButton(onClick={reason=r},enabled=!busy){Text((if(reason==r)"✓ " else "")+r.title)}}
            GapField("Производитель ЭБУ",maker,!busy){maker=it}
            GapField("Артикул",part,!busy){part=it}
            GapField("Ревизия HW",hw,!busy){hw=it}
            GapField("Версия SW",sw,!busy){sw=it}
            if(route==initialRoute&&format==initialFormat&&origin==initialOrigin&&hints.isNotEmpty()){
                Text("Технические признаки из разбора (выберите один; расшифровка не подтверждена)")
                if(batchKeys.isNotEmpty()) OutlinedButton(onClick={batchConfirm=true},
                    enabled=editable&&!busy&&!batchSaved,modifier=Modifier.fillMaxWidth()){
                    Text(if(batchSaved)"Список сохранён" else "Сохранить все признаки ("+batchKeys.size+")")
                }
                val visibleHints=remember(hints,format){hints.filter{MiniGapQueue.accepts(it.kind,format)}.take(128)}
                val safeHintPage=hintPage.coerceIn(0,miniReferenceLastPage(visibleHints.size))
                Text("Признаков: "+visibleHints.size,style=MaterialTheme.typography.labelMedium)
                visibleHints.drop(safeHintPage*MINI_REFERENCE_PAGE_SIZE).take(MINI_REFERENCE_PAGE_SIZE).forEach{hint->
                    TextButton(onClick={tokenKind=hint.kind;token=hint.token;reason=if(hint.kind==MiniGapTokenKind.UDS_NRC)MiniGapReason.MEMORY_UNAVAILABLE else MiniGapReason.NO_DICTIONARY},enabled=!busy){Text(hint.token)}
                }
                if(!busy)MiniReferencePager(safeHintPage,visibleHints.size){hintPage=it}
            }
            MiniGapTokenKind.entries.filter{MiniGapQueue.accepts(it,format)}.forEach{k->
                TextButton(onClick={tokenKind=k;token=""},enabled=!busy){Text((if(tokenKind==k)"✓ " else "")+k.title)}
            }
            if(tokenKind!=MiniGapTokenKind.NONE)GapField("Код / SID",token,!busy){token=it}
            Button(onClick={
                val candidate=key?:return@Button
                busy=true;message=""
                scope.launch{
                    try{
                        val ok=withContext(Dispatchers.IO){store.save(candidate)}
                        readState=withContext(Dispatchers.IO){store.read()}
                        pending=MiniResearchSync.pending(context)
                        message=if(ok)"Запись сохранена" else "Лимит или ошибка записи; старые случаи не удалены"
                    }finally{busy=false}
                }
            },enabled=editable&&valid&&!busy,modifier=Modifier.fillMaxWidth()){Text("Сохранить случай")}
            if(!valid)Text("Проверьте поля и код. Для неизвестного кода требуется сам код.")
            if(message.isNotEmpty())Text(message)
            HorizontalDivider()
            val matching=rows.filter{it.key.vehicle==kind}
            val lastPage=((matching.size-1).coerceAtLeast(0))/20
            val safePage=page.coerceIn(0,lastPage)
            matching.drop(safePage*20).take(20).forEach{r->
                val k=r.key
                Text(k.reason.title+" · "+r.occurrences+" повторов")
                Text(listOf(k.manufacturer,k.part,k.hardware,k.software,k.token).filter{it.isNotBlank()}.joinToString(" · "))
                Text(k.route.title+" · "+k.format.title+" · "+k.origin.title,style=MaterialTheme.typography.bodySmall)
                TextButton(onClick={pendingRemove=k},enabled=editable&&!busy){Text("Удалить случай")}
            }
            if(matching.size>20){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={page=safePage-1},enabled=!busy&&safePage>0,modifier=Modifier.weight(1f)){Text("Назад")}
                    OutlinedButton(onClick={page=safePage+1},enabled=!busy&&safePage<lastPage,modifier=Modifier.weight(1f)){Text("Далее")}
                }
                Text("Страница "+(safePage+1)+" / "+(lastPage+1))
            }
            Text("Исследовательская очередь. Запись не подтверждает совместимость; полный трафик не сохраняется.")
            if(kind==VehicleKind.TRAILER){HorizontalDivider();MiniDisplayGapJournal()}
    }
    // Child confirmations must be composed after their fullscreen parent.
    if(batchConfirm) AlertDialog(onDismissRequest={batchConfirm=false},
        title={MiniConnectionDialogTitle("Сохранить технические признаки?")},
        text={Text("Записей: "+batchKeys.size+". Без производителя, артикула, HW/SW и полного трафика. При включённой отправке записи попадут в очередь сервера. Повторное сохранение увеличивает счётчик.")},
        confirmButton={TextButton(enabled=editable&&!busy&&batchKeys.isNotEmpty()&&!batchSaved,onClick={
            val selected=batchKeys
            batchConfirm=false;busy=true;message=""
            scope.launch{
                try{
                    val ok=withContext(Dispatchers.IO){store.saveBatch(selected)}
                    readState=withContext(Dispatchers.IO){store.read()}
                    pending=MiniResearchSync.pending(context)
                    batchSaved=ok
                    message=if(ok)"Сохранено признаков: "+selected.size else "Не сохранено: лимит или ошибка записи; предыдущие случаи сохранены"
                }finally{busy=false}
            }
        }){Text("Сохранить")}},dismissButton={TextButton(onClick={batchConfirm=false}){Text("Отмена")}})
    if(pendingRemove!=null) AlertDialog(onDismissRequest={pendingRemove=null},title={MiniConnectionDialogTitle("Удалить запись?")},
        text={Text("Счётчик повторений также будет удалён.")},
        confirmButton={TextButton(enabled=editable&&!busy,onClick={
            val k=pendingRemove?:return@TextButton
            pendingRemove=null;busy=true
            scope.launch{
                try{
                    val result=withContext(Dispatchers.IO){store.remove(k)}
                    readState=withContext(Dispatchers.IO){store.read()}
                    message=if(result)"Запись удалена" else "Ошибка сохранения"
                }finally{busy=false}
            }
        }){Text("Удалить")}},dismissButton={TextButton(onClick={pendingRemove=null}){Text("Отмена")}})
}
@Composable
private fun GapField(label:String,value:String,enabled:Boolean,onChange:(String)->Unit){
    OutlinedTextField(value,{if(it.length<=48)onChange(it)},enabled=enabled,label={Text(label)},singleLine=true,modifier=Modifier.fillMaxWidth())
}
