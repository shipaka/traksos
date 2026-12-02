package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniDisplayGapSave(report:DisplayBatchReport,targetId:String?){
    val context=LocalContext.current
    val store=remember(context){MiniDisplayGapStore(context)}
    val scope=rememberCoroutineScope()
    val keys=remember(report,targetId){MiniDisplayGapQueue.plan(report,targetId)}
    var confirm by remember(report,targetId){mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var saved by remember(report,targetId){mutableStateOf(false)}
    var message by remember(report,targetId){mutableStateOf("")}
    if(keys.isNotEmpty()){
        OutlinedButton(onClick={confirm=true},enabled=!busy&&!saved,modifier=Modifier.fillMaxWidth()){
            Text(if(saved)"Сохранено в локальном журнале" else "Сохранить неизвестные и частичные коды ("+keys.size+")")
        }
        if(confirm)AlertDialog(onDismissRequest={confirm=false},title={Text("Сохранить справочные наблюдения?")},
            text={Text("Только локально: редакция, выбранное семейство и "+keys.size+" технических кодов. Не добавляйте личные данные или идентификаторы автомобиля. Это не электронные DTC. Отправки на сервер нет.")},
            confirmButton={TextButton(enabled=!busy,onClick={
                confirm=false;busy=true
                scope.launch{
                    try{
                        val ok=withContext(Dispatchers.IO){store.save(keys)}
                        saved=ok;message=if(ok)"Сохранено" else "Лимит или ошибка чтения/записи; предыдущие записи не заменены"
                    }finally{busy=false}
                }
            }){Text("Сохранить")}},dismissButton={TextButton(onClick={confirm=false}){Text("Отмена")}})
    }
    val omitted=report.partial+report.unknown-keys.size
    if(omitted>0)Text("Не сохраняются строк: "+omitted+" — неподходящий формат технического кода или редакция вне семейства.")
    if(message.isNotEmpty())Text(message)
}

@Composable
internal fun MiniDisplayGapJournal(){
    val context=LocalContext.current
    val store=remember(context){MiniDisplayGapStore(context)}
    val scope=rememberCoroutineScope()
    var rows by remember{mutableStateOf(store.read())}
    var remove by remember{mutableStateOf<MiniDisplayGapKey?>(null)}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var exportText by remember{mutableStateOf<String?>(null)}
    val exportPicker=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")){uri->
        val data=exportText;exportText=null
        if(uri!=null&&data!=null){
            busy=true
            scope.launch{
                try{
                    val ok=withContext(Dispatchers.IO){
                        runCatching{context.contentResolver.openOutputStream(uri,"wt")?.use{it.write(data.toByteArray(Charsets.UTF_8));true}==true}.getOrDefault(false)
                    }
                    message=if(ok)"Файл сохранён. Передайте его администратору после проверки содержания." else "Не удалось записать файл"
                }finally{busy=false}
            }
        }
    }
    Text("Неизвестные отображаемые коды — локально")
    Text("Отдельно от электронных DTC; передача только вручную через администратора.")
    var pendingOnly by remember{mutableStateOf(false)}
    val fingerprint=remember(context){MiniInstalledSourceVersion.fingerprint(context)}
    Text("Установленный APK: "+BuildConfig.VERSION_NAME+" ("+BuildConfig.VERSION_CODE+")")
    Text("SHA-256 комплекта Kotlin: "+(fingerprint?:"недоступен"),style=MaterialTheme.typography.bodySmall)
    val current=rows
    if(current==null)Text("Журнал повреждён или недоступен. Автоматическая перезапись запрещена.")
    else{
        Text("Записей: "+current.size+" / "+MiniDisplayGapQueue.LIMIT)
        val recheck=remember(current){MiniDisplayGapRecheck.review(current)}
        Text("По установленному справочнику: точных "+recheck.exact+" · частичных "+recheck.partial+" · неизвестных "+recheck.unknown+" · вне области "+recheck.outside)
        Text("Справочное совпадение не означает устранение неисправности. Исходный журнал сохраняется.")
        Row{
            Checkbox(checked=pendingOnly,onCheckedChange={pendingOnly=it},enabled=!busy)
            Text("Экспортировать только без точной расшифровки")
        }
        val snapshot=if(pendingOnly)recheck.pendingSnapshot() else current
        OutlinedButton(enabled=!busy&&snapshot.isNotEmpty(),onClick={
            val data=MiniDisplayGapExport.json(snapshot)
            if(data!=null){exportText=data;exportPicker.launch("traksos-display-gaps.json")}
            else message="Нет корректных записей для выгрузки"
        }){Text("Экспорт JSON для администратора")}
        recheck.rows.forEach{checked->
            val row=checked.original
            Text(row.key.edition.title+" · "+row.key.code)
            Text((row.key.targetId?:"Семейство не установлено")+" · "+
                (if(row.key.status==DisplayBatchStatus.PARTIAL_FIELDS)"Частичные поля" else "Нет совпадения")+
                " · сохранений: "+row.observations)
            Text(when(checked.current){
                DisplayGapCurrentState.EXACT_REFERENCE->"Сейчас: точное справочное совпадение"
                DisplayGapCurrentState.PARTIAL_FIELDS->"Сейчас: только отдельные поля"
                DisplayGapCurrentState.NOT_FOUND->"Сейчас: нет расшифровки"
                DisplayGapCurrentState.OUTSIDE_SCOPE->"Сейчас: вне области редакции"
            })
            when(checked.sourceClass){
                DisplayBatchSourceClass.PRELIMINARY->Text("Предварительный источник — требуется сверка")
                DisplayBatchSourceClass.AUXILIARY->Text("Вспомогательный модуль")
                DisplayBatchSourceClass.SCOPED_REFERENCE->Unit
            }
            checked.lookup?.let{match->
                match.component?.let{Text(it)}
                match.condition?.let{Text(it)}
                match.source?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
            }
            TextButton(onClick={remove=row.key},enabled=!busy){Text("Удалить")}
        }
    }
    if(message.isNotEmpty())Text(message)
    remove?.let{key->
        AlertDialog(onDismissRequest={remove=null},title={Text("Удалить локальную запись?")},
            text={Text(key.edition.title+" · "+key.code)},
            confirmButton={TextButton(enabled=!busy,onClick={
                remove=null;busy=true
                scope.launch{
                    try{
                        val ok=withContext(Dispatchers.IO){store.remove(key)}
                        rows=withContext(Dispatchers.IO){store.read()}
                        message=if(ok)"Удалено" else "Не удалось удалить"
                    }finally{busy=false}
                }
            }){Text("Удалить")}},dismissButton={TextButton(onClick={remove=null}){Text("Отмена")}})
    }
}
