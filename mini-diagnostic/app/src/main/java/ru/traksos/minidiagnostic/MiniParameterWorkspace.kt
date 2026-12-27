package ru.traksos.minidiagnostic

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

internal enum class MiniParameterStartResult { RESERVED, HISTORY_FULL, STORE_UNAVAILABLE }

internal class MiniParameterStore(private val dir:File) {
    companion object { private val writeLock=Any() }
    private val pattern=Regex("params-(DEMO|VERIFIED_ECU)-[0-9]+-[0-9a-f-]{36}(\\.partial)?\\.csv")
    private fun stem(file:File)=file.name.removeSuffix(".csv").removeSuffix(".partial")
    fun files():List<File> {
        if(!dir.exists())return emptyList()
        val entries=dir.listFiles()?:error("HISTORY_UNAVAILABLE")
        return entries.filter{it.isFile && pattern.matches(it.name) && it.length() in 1..1_048_576}
            .groupBy{stem(it)}.values.map{group->group.firstOrNull{!it.name.endsWith(".partial.csv")}?:group.first()}
            .sortedWith(compareByDescending<File>{it.lastModified()}.thenBy{it.name})
    }
    // Older builds stored fixtures in this directory. Leave them untouched,
    // outside both the driver-facing history and the support ZIP.
    fun ecuFiles():List<File> = files().filter(MiniParameterHistoryFilter.ALL::matches)

    fun save(r:MiniParameterRecording,id:String=UUID.randomUUID().toString(),partial:Boolean=false):File = synchronized(writeLock){
        check(r.samples.isNotEmpty()){"EMPTY_RECORD"}
        require(UUID.fromString(id).toString()==id)
        require(!partial || r.stoppedEarly)
        check(dir.isDirectory || dir.mkdirs()){"DIRECTORY"}
        val base="params-"+r.origin.name+"-"+r.samples.first().utcMs+"-"+id
        val complete=File(dir,base+".csv")
        val pending=File(dir,base+".partial.csv")
        if(complete.isFile)return@synchronized complete
        val sourcePrefix="params-"+r.origin.name+"-"
        check(pending.isFile || files().count{it.name.startsWith(sourcePrefix)}<MINI_PARAMETER_HISTORY_CAPACITY){"HISTORY_FULL"}
        val bytes=MiniParameterCsv.encode(r).toByteArray(Charsets.UTF_8)
        check(bytes.size<=1_048_576){"FILE_LIMIT"}
        // Checkpoints are append-only CSV snapshots. An older asynchronous write
        // must never replace a longer checkpoint or the final file.
        if(partial && pending.isFile && pending.length()>=bytes.size)return@synchronized pending
        val dest=if(partial)pending else complete
        val temp=File.createTempFile("params-",".tmp",dir)
        try {
            temp.outputStream().use{it.write(bytes);it.fd.sync()}
            check(temp.renameTo(dest)){"SAVE_FAILED"}
            if(!partial)pending.delete()
            dest
        } finally {temp.delete()}
    }
    // The first durable partial file reserves the same history slot as the final CSV.
    // Reusing save avoids a race between a separate capacity check and the write.
    fun reserveInitial(partial:MiniParameterRecording,id:String):MiniParameterStartResult =
        try{
            save(partial,id,partial=true)
            MiniParameterStartResult.RESERVED
        }catch(e:IllegalStateException){
            if(e.message=="HISTORY_FULL")MiniParameterStartResult.HISTORY_FULL
            else MiniParameterStartResult.STORE_UNAVAILABLE
        }catch(_:Exception){
            MiniParameterStartResult.STORE_UNAVAILABLE
        }

    fun delete(file:File):Boolean=synchronized(writeLock){
        if(!files().any{it==file})return@synchronized false
        val pending=File(dir,stem(file)+".partial.csv")
        if(pending!=file && pending.exists() && !pending.delete())return@synchronized false
        file.delete()
    }
}

/** The live reader owns its connection state. This catalogue does not infer a
 * connection, start a stream or fabricate values for an unreported channel. */
@Composable
internal fun MiniParameterWorkspace(system:TruckSystem){
    val groups=remember(system){MiniParameterCatalog.groups(system)}
    var importOpen by remember(system){mutableStateOf(false)}
    var expanded by rememberSaveable(system){mutableStateOf<String?>(null)}
    var query by rememberSaveable(system){mutableStateOf("")}
    Text("Параметры ЭБУ",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    if(system==TruckSystem.ENGINE){
        OutlinedButton(onClick={importOpen=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text("Разобрать параметры из CAN-записи")
        }
        if(importOpen)MiniJ1939ParameterDialog{importOpen=false}
    }
    if(groups.isEmpty()){
        Text("Для этой системы пока нет справочника параметров.")
        return
    }
    Text("Справочник параметров",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
    Text("Здесь перечислены возможные датчики и единицы измерения. Набор зависит от комплектации. Текущие показания здесь не выводятся.",
        style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
    if(groups.size>1)OutlinedTextField(query,{query=it.take(60);expanded=null},singleLine=true,
        label={Text("Найти параметр")},modifier=Modifier.fillMaxWidth())
    val matches=remember(groups,query){
        val term=query.trim()
        groups.mapNotNull{group->
            if(term.isBlank() || group.title.contains(term,true))group
            else group.graphs.filter{graph->
                graph.title.contains(term,true) || graph.channels.any{it.title.contains(term,true)}
            }.takeIf{it.isNotEmpty()}?.let{group.copy(graphs=it)}
        }
    }
    if(matches.isEmpty())Text("По этому запросу ничего не найдено.")
    matches.forEach{group->
        val opened=expanded==group.title
        OutlinedCard(Modifier.fillMaxWidth()){
            TextButton(onClick={expanded=if(opened)null else group.title},
                modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){
                Text(group.title,modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold)
                Text(group.graphs.size.toString()+"   "+if(opened)"−" else "+")
            }
            if(opened)group.graphs.forEach{graph->
                HorizontalDivider()
                Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                    Text(graph.title,style=MaterialTheme.typography.titleSmall)
                    Text(graph.channels.joinToString(" · "){it.title+" ("+it.unit+")"},
                        style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
internal fun MiniParameterFileActions(file:File){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var uri by remember(file){mutableStateOf<Uri?>(null)}
    var busy by remember(file){mutableStateOf(false)}
    var message by remember(file){mutableStateOf("")}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")){dest->
        if(dest!=null){
            busy=true;uri=null
            scope.launch{
                val ok=withContext(Dispatchers.IO){runCatching{
                    require(file.isFile && file.length() in 1..1_048_576)
                    context.contentResolver.openOutputStream(dest,"wt")?.use{out->file.inputStream().use{it.copyTo(out)}}?:error("NO_OUTPUT")
                }.isSuccess}
                uri=if(ok)dest else null
                message=if(ok)"CSV сохранён. Теперь его можно отправить." else "Не удалось сохранить CSV. Локальная запись сохранена."
                busy=false
            }
        }
    }
    OutlinedButton(onClick={runCatching{picker.launch(file.name)}.onFailure{message="Не удалось открыть сохранение файла."}},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Сохранить CSV в файл")}
    OutlinedButton(onClick={
        uri?.let{u->
            runCatching{
                val intent=Intent(Intent.ACTION_SEND).apply{
                    type="text/csv"
                    putExtra(Intent.EXTRA_STREAM,u)
                    clipData=ClipData.newRawUri("TrakSOS CSV",u)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                context.startActivity(Intent.createChooser(intent,"Отправить запись параметров"))
            }.onFailure{message="Не удалось открыть отправку. Файл можно отправить из файлового менеджера."}
        }
    },enabled=!busy && uri!=null,modifier=Modifier.fillMaxWidth()){Text("Отправить сохранённый CSV")}
    if(message.isNotEmpty())Text(message,style=MaterialTheme.typography.bodySmall)
}

// Keep all local recordings available without composing the entire history at once.
// Files are never evicted automatically: at the boundary a new recording is
// refused, while an existing crash-recovery checkpoint can still be completed.
internal const val MINI_PARAMETER_HISTORY_CAPACITY=200
internal const val MINI_HISTORY_PAGE_SIZE=8
internal fun miniHistoryLastPage(count:Int):Int = ((count.coerceAtLeast(1)-1)/MINI_HISTORY_PAGE_SIZE)

// Restore only an exact entry from the current validated store listing, never
// a path supplied by saved state and never an active recording or permission.
internal fun miniRestoreParameterFile(files:List<File>,name:String?):File? =
    name?.let{wanted->files.singleOrNull{it.name==wanted}}

@Composable
internal fun MiniParameterHistory(){
    val context=LocalContext.current
    val store=remember(context){MiniParameterStore(File(context.noBackupFilesDir,"parameter-recordings-v1"))}
    val scope=rememberCoroutineScope()
    var files by remember{mutableStateOf<List<File>>(emptyList())}
    var loaded by remember{mutableStateOf(false)}
    var loadError by remember{mutableStateOf(false)}
    var deleting by remember{mutableStateOf(false)}
    var refresh by remember{mutableIntStateOf(0)}
    var filter by remember{mutableStateOf(MiniParameterHistoryFilter.ALL)}
    var page by rememberSaveable{mutableIntStateOf(0)}
    var openedName by rememberSaveable{mutableStateOf<String?>(null)}
    val filteredCount=files.count(filter::matches)
    val (currentPage,shownFiles)=remember(files,filter,page){miniParameterHistoryPage(files,filter,page)}
    val opened=miniRestoreParameterFile(shownFiles,openedName)
    var remove by remember{mutableStateOf<File?>(null)}
    var message by remember{mutableStateOf("")}
    DisposableEffect(context){
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_START)refresh++}
        lifecycle?.addObserver(observer)
        onDispose{lifecycle?.removeObserver(observer)}
    }
    LaunchedEffect(store,refresh){
        loaded=false
        loadError=false
        val result=withContext(Dispatchers.IO){runCatching{store.ecuFiles()}}
        result.onSuccess{updated->
            files=updated
            page=page.coerceIn(0,miniHistoryLastPage(files.count(filter::matches)))
            if(openedName!=null && miniRestoreParameterFile(files,openedName)==null)openedName=null
        }.onFailure{loadError=true}
        loaded=true
    }
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(if(loaded&&!loadError)"Записи параметров · "+files.size+" / "+MINI_PARAMETER_HISTORY_CAPACITY else "Записи параметров",fontWeight=FontWeight.Bold)
            OutlinedButton(onClick={refresh++},enabled=loaded&&!deleting,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Обновить список")}
            if(!loaded||deleting)MiniLoadingLine()
            if(loadError)Text("Не удалось прочитать локальную историю. Повторите обновление списка.",color=MaterialTheme.colorScheme.error)
            if(loaded&&!loadError&&files.isEmpty())MiniEmptyState("Записей пока нет","Здесь будут сохранённые показания блоков.")
            if(loaded&&!loadError&&files.isNotEmpty()){
                val columns=miniAdaptiveColumns()
                MiniParameterHistoryFilter.entries.chunked(columns).forEach{row->
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        row.forEach{item->
                            FilterChip(selected=filter==item,onClick={filter=item;page=0;openedName=null},enabled=!deleting,
                                label={Text(item.title)},modifier=Modifier.weight(1f).heightIn(min=48.dp))
                        }
                        if(columns==2&&row.size==1)Spacer(Modifier.weight(1f))
                    }
                }
                Text("Показано записей: "+filteredCount+" из "+files.size,style=MaterialTheme.typography.labelMedium)
                if(shownFiles.isEmpty())MiniEmptyState("Нет записей в этой категории","Выберите другой фильтр.")
            }
            if(loaded&&!loadError&&!deleting)shownFiles.forEach{file->
                key(file.name){
                    OutlinedCard(onClick={openedName=if(opened==file)null else file.name},modifier=Modifier.fillMaxWidth()){
                        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            MiniTileScene("DATA",Modifier.size(52.dp))
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text("Запись ЭБУ"+(if(file.name.endsWith(".partial.csv"))" · прервана, восстановлена" else ""),fontWeight=FontWeight.Bold)
                                Text(java.text.DateFormat.getDateTimeInstance().format(java.util.Date(file.lastModified())),style=MaterialTheme.typography.bodySmall)
                                Text("CSV · "+((file.length()+1023)/1024)+" КБ",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(if(opened==file)"−" else "+",color=MaterialTheme.colorScheme.primary)
                        }
                    }
                    if(opened==file){
                        if(file.name.endsWith(".partial.csv"))Text("Сохранены отсчёты до прерывания. Запись не продолжена автоматически.",style=MaterialTheme.typography.bodySmall)
                        MiniParameterFileActions(file)
                        TextButton(onClick={remove=file},enabled=!deleting,modifier=Modifier.heightIn(min=48.dp)){Text("Удалить запись")}
                    }
                }
            }
            if(loaded&&!loadError&&!deleting)MiniReferencePager(currentPage,filteredCount,MINI_HISTORY_PAGE_SIZE){page=it;openedName=null}
            if(message.isNotEmpty())Text(message)
        }
    }
    remove?.let{file->
        AlertDialog(onDismissRequest={remove=null},title={MiniConnectionDialogTitle("Удалить запись параметров?")},
            text={Text("Будет удалена только локальная копия. Сохранённые внешние CSV останутся.")},
            confirmButton={TextButton(onClick={
                if(!deleting){
                    deleting=true
                    remove=null
                    scope.launch{
                        val ok=withContext(Dispatchers.IO){runCatching{store.delete(file)}.getOrDefault(false)}
                        message=if(ok)"Запись удалена" else "Не удалось удалить запись"
                        openedName=null
                        loaded=false
                        refresh++
                        deleting=false
                    }
                }
            },enabled=!deleting){Text("Удалить")}},
            dismissButton={TextButton(onClick={remove=null}){Text("Отмена")}})
    }
}
