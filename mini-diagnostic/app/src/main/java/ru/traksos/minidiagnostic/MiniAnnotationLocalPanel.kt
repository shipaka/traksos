package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private fun localLabel(code:MiniLocalCode)=when(code){
    MiniLocalCode.READY->"Локальная очередь"
    MiniLocalCode.NOT_ENROLLED->"Защищённое хранилище ещё не настроено"
    MiniLocalCode.ENROLLED->"Хранилище создано"
    MiniLocalCode.QUEUED,MiniLocalCode.ALREADY_QUEUED->"Сохранено на устройстве. Отправка не подтверждена."
    MiniLocalCode.RESUMED->"Повтор разрешён. Отправка не подтверждена."
    MiniLocalCode.NOTHING_TO_RESUME->"Нет доступной операции для повтора"
    MiniLocalCode.INACTIVE->"Доступ недоступен или изменился"
    MiniLocalCode.BUSY->"Очередь занята. Повторите с теми же данными."
    MiniLocalCode.WRONG_REPORT->"Отчёт не найден в личной истории"
    MiniLocalCode.INVALID->"Проверьте комментарий и фотографии"
    MiniLocalCode.CONFLICT->"Конфликт идентификатора операции. Требуется сверка."
    MiniLocalCode.CAPACITY->"Локальная очередь заполнена"
    MiniLocalCode.STORAGE_FAILURE->"Сохранение не подтверждено. Не удаляйте исходные данные."
    MiniLocalCode.DRAFT_SAVED->"Черновик сохранён в защищённом хранилище. В очередь отправки не добавлен."
    MiniLocalCode.DRAFT_DISCARDED->"Черновик удалён с устройства."
    MiniLocalCode.NO_DRAFT->"Черновик отсутствует. Это не подтверждение отправки."
    MiniLocalCode.SERVER_ACKNOWLEDGED->"Получено подтверждение приёма дополнения сервером."
    MiniLocalCode.HISTORY_RECONCILED->"Сверка с доступной историей сервера выполнена."
    MiniLocalCode.HISTORY_UNAVAILABLE->"История сервера недоступна. Локальные данные не изменены."
}

// Candidate slot only. Host must supply a real private report/account and
// current-scope predicate, not a demo report. Do not mount until the release
// gates, lifecycle and worker factory have been accepted.
@Composable
internal fun MiniAnnotationLocalPanel(accountId:String,reportId:String,enabled:Boolean,
    isCurrent:()->Boolean,onQueued:()->Unit = {}){
    if(!enabled)return
    key(accountId,reportId){
        val context=LocalContext.current.applicationContext
        val latestEnabled by rememberUpdatedState(enabled)
        val latestCurrent by rememberUpdatedState(isCurrent)
        val latestQueued by rememberUpdatedState(onQueued)
        val capture=remember(context){miniLocalCapture(context){latestEnabled&&latestCurrent()}}
        val scope=rememberCoroutineScope()
        val photos=remember{mutableStateListOf<MiniLocalPhoto>()}
        var comment by remember{mutableStateOf("")}
        var operation by remember{mutableStateOf(UUID.randomUUID().toString())}
        var observedAt by remember{mutableLongStateOf(System.currentTimeMillis())}
        var result by remember{mutableStateOf<MiniLocalResult?>(null)}
        var message by remember{mutableStateOf("")}
        var enrolled by remember{mutableStateOf(false)}
        var busy by remember{mutableStateOf(false)}
        var frozen by remember{mutableStateOf(false)}
        val alive=remember{java.util.concurrent.atomic.AtomicBoolean(true)}
        fun visible()=alive.get()&&latestEnabled&&latestCurrent()
        DisposableEffect(Unit){
            onDispose{alive.set(false);photos.forEach{it.bytes.fill(0)}}
        }
        fun clearEditor(){
            photos.forEach{it.bytes.fill(0)};photos.clear();comment=""
            operation=UUID.randomUUID().toString();observedAt=System.currentTimeMillis();frozen=false
        }
        fun refresh(){
            if(busy||!visible())return
            busy=true
            scope.launch{
                try{
                    val r=withContext(Dispatchers.IO){capture.status(accountId,reportId)}
                    if(visible()){
                        if(r.savedDraft?.operationId==operation)clearEditor()
                        result=r;message=localLabel(r.code);enrolled=r.observed
                    }
                }finally{busy=false}
            }
        }
        LaunchedEffect(Unit){refresh()}
        val picker=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
            if(uri!=null&&!busy&&!frozen&&photos.size<5&&visible()){
                busy=true
                scope.launch{
                    var selected:MiniLocalPhoto?=null
                    try{
                        withContext(Dispatchers.IO){selected=runCatching{MiniLocalPhotoReader.read(context,uri)}.getOrNull()}
                        val p=selected
                        if(visible()){
                            if(p!=null&&photos.size<5){photos.add(p);selected=null;message=""}
                            else message="Фото не принято: JPEG, PNG или WebP, от 1 000 до 600 000 байт."
                        }
                    }finally{selected?.bytes?.fill(0);busy=false}
                }
            }
        }
        if(!visible())return@key
        Card(Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Комментарий и фотографии",style=MaterialTheme.typography.titleMedium)
                Text("Дополнения не изменяют исходный отчёт диагностики.")
                if(message.isNotEmpty())Text(message)
                val r=result
                if(r?.code==MiniLocalCode.NOT_ENROLLED){
                    Text("Данные сохраняются на этом устройстве. Смена аккаунта блокируется до согласованного удаления хранилища.")
                    Button(enabled=!busy,onClick={
                        busy=true;scope.launch{
                            try{
                                val next=withContext(Dispatchers.IO){capture.enroll(accountId,reportId)}
                                if(visible()){result=next;message=localLabel(next.code);enrolled=next.observed}
                            }finally{busy=false}
                        }
                    }){Text("Настроить защищённое хранилище")}
                }
                val ready=enrolled&&r?.code !in setOf(MiniLocalCode.NOT_ENROLLED,MiniLocalCode.INACTIVE,MiniLocalCode.WRONG_REPORT)
                if(ready&&r?.anotherDraftExists==true)Text("В другом отчёте уже есть сохранённый черновик. Откройте тот отчёт.")
                val saved=r?.savedDraft
                if(ready&&saved!=null){
                    Text("Восстановленный черновик",style=MaterialTheme.typography.titleSmall)
                    saved.comment?.let{Text(it)}
                    Text("Оригиналы фото: "+saved.photos.size+". В очередь отправки ещё не добавлен.")
                    var confirmDiscard by remember(saved.operationId){mutableStateOf(false)}
                    if(confirmDiscard)AlertDialog(onDismissRequest={confirmDiscard=false},
                        title={Text("Удалить сохранённый черновик?")},text={Text("Комментарий и локальные копии фото будут удалены. Исходный диагностический отчёт не изменится.")},
                        confirmButton={TextButton(onClick={
                            confirmDiscard=false;busy=true;scope.launch{
                                try{
                                    val next=withContext(Dispatchers.IO){capture.discardDraft(accountId,reportId,saved.operationId)}
                                    if(visible()){result=next;enrolled=next.observed;message=localLabel(next.code)}
                                }finally{busy=false}
                            }
                        }){Text("Удалить")}},dismissButton={TextButton(onClick={confirmDiscard=false}){Text("Отмена")}})
                    Button(enabled=!busy,onClick={
                        busy=true;scope.launch{
                            try{
                                val next=withContext(Dispatchers.IO){capture.promoteDraft(accountId,reportId,saved.operationId)}
                                if(visible()){
                                    result=next;enrolled=next.observed;message=localLabel(next.code)
                                    if(next.code in setOf(MiniLocalCode.QUEUED,MiniLocalCode.ALREADY_QUEUED))latestQueued()
                                }
                            }finally{busy=false}
                        }
                    }){Text("Добавить в очередь отправки")}
                    TextButton(enabled=!busy,onClick={confirmDiscard=true}){Text("Удалить черновик")}
                }
                if(ready&&saved==null&&r?.anotherDraftExists!=true){
                    OutlinedTextField(comment,{if(it.length<=2000)comment=it},enabled=!busy&&!frozen,
                        label={Text("Комментарий")},modifier=Modifier.fillMaxWidth(),minLines=2,maxLines=5)
                    Text("Фото: ${photos.size}/5. Оригиналы, без сжатия.")
                    for((i,p) in photos.withIndex()){
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                            Text("Фото ${i+1} · ${p.bytes.size} байт")
                            TextButton(enabled=!busy&&!frozen,onClick={photos.remove(p);p.bytes.fill(0)}){Text("Убрать")}
                        }
                    }
                    OutlinedButton(enabled=!busy&&!frozen&&photos.size<5,onClick={picker.launch("image/*")}){Text("Добавить фото")}
                    if(frozen)Text("Данные закреплены за этой операцией. Повтор использует те же идентификаторы.")
                    Button(enabled=!busy&&(comment.isNotBlank()||photos.isNotEmpty()),onClick={
                        val draft=comment
                        val op=operation
                        val time=observedAt
                        val copies=photos.map{MiniLocalPhoto(it.id,it.mediaType,it.bytes.copyOf())}
                        frozen=true;busy=true
                        scope.launch{
                            try{
                                val next=withContext(Dispatchers.IO){capture.saveDraft(accountId,reportId,op,time,draft,copies)}
                                if(visible()){
                                    result=next;message=localLabel(next.code)
                                    if(next.code==MiniLocalCode.DRAFT_SAVED){
                                        clearEditor()
                                    }else if(next.code in setOf(MiniLocalCode.INVALID,MiniLocalCode.CAPACITY,
                                        MiniLocalCode.NOT_ENROLLED,MiniLocalCode.WRONG_REPORT,MiniLocalCode.INACTIVE)){
                                        frozen=false
                                    }
                                }
                            }finally{copies.forEach{it.bytes.fill(0)};busy=false}
                        }
                    }){Text(if(frozen)"Повторить сохранение" else "Сохранить черновик на устройстве")}
                }
                if(r!=null&&r.observed){
                    Text("Ожидают обработки для отчёта: ${r.rows.size}. Всего в очереди: ${r.totalPending}.")
                    Text("Подтверждения сервера на этом устройстве: ${r.confirmed.size}.")
                    if(r.receiptHistoryIncomplete)Text("Локальная история подтверждений может быть неполной.")
                    Text("Отсутствие подтверждения не означает, что сервер не получил дополнение.")
                    for(receipt in r.confirmed.takeLast(10).asReversed()){
                        Text("Принято сервером · ${receipt.operationId.takeLast(8)} · фото: ${receipt.photoCount}")
                    }
                    if(r.confirmed.size>10)Text("Показаны 10 последних локальных подтверждений.")
                    r.reconciliation?.let{summary->
                        Text("Сервер: ${summary.serverCount}. Добавлено подтверждений: ${summary.imported}.")
                        if(summary.matchedPending>0)Text("Совпали с очередью: ${summary.matchedPending}. Операции сохранены для штатного подтверждения.")
                        if(summary.conflicting>0)Text("Расхождения: ${summary.conflicting}. Импорт остановлен.")
                        if(summary.notObservedPending>0)Text("Не найдены в доступной истории: ${summary.notObservedPending}. Это не отказ сервера.")
                    }
                    OutlinedButton(enabled=!busy,onClick={
                        busy=true;scope.launch{
                            try{
                                val next=withContext(Dispatchers.IO){capture.reconcile(accountId,reportId)}
                                if(visible()){
                                    result=next;enrolled=next.observed;message=localLabel(next.code)
                                }
                            }finally{busy=false}
                        }
                    }){Text("Сверить с сервером")}
                    for((index,row) in r.rows.withIndex()){
                        Text("Дополнение ${index+1} · фото подтверждено: ${row.uploadedCount}/${row.photoCount}")
                        Text(when{
                            row.blocked!=null->"Требуется проверка: "+when(row.blocked){
                                MiniAnnotationBlock.ACCESS->"доступ"
                                MiniAnnotationBlock.CONFLICT->"конфликт данных"
                                MiniAnnotationBlock.CAPACITY->"лимит"
                                MiniAnnotationBlock.INVALID->"неверные данные"
                                MiniAnnotationBlock.LOCAL_FILE->"локальный файл"
                                MiniAnnotationBlock.UNEXPECTED->"неизвестный ответ"
                            }
                            !row.reportAcknowledged->"Ожидает подтверждения исходного отчёта"
                            else->"Ожидает синхронизации"
                        })
                        if(row.blocked!=null&&row.firstInQueue){
                            TextButton(enabled=!busy,onClick={
                                busy=true;scope.launch{
                                    try{
                                        val next=withContext(Dispatchers.IO){capture.resume(accountId,reportId,row.operationId)}
                                        if(visible()){result=next;message=localLabel(next.code);if(next.code==MiniLocalCode.RESUMED)latestQueued()}
                                    }finally{busy=false}
                                }
                            }){Text("Разрешить повтор")}
                        }
                    }
                }
                TextButton(enabled=!busy,onClick={refresh()}){Text("Обновить состояние")}
            }
        }
    }
}
