package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import java.io.File

@Composable
internal fun BluetoothReadingHistory(journal:AutocomLocalJournal,revision:Long,enabled:Boolean){
    var open by remember{mutableStateOf(false)}
    OutlinedButton(onClick={open=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Text("Сеансы Bluetooth · ошибки и параметры")
    }
    var expanded by remember { mutableStateOf(false) }
    OutlinedButton(onClick={expanded=true},enabled=enabled,modifier=Modifier.fillMaxWidth()){Text("J1939 · справочник 1 384 полей")}
    if(expanded) ArchiveSignalsDialog(null){expanded=false}
    if(!open)return
    var sessions by remember(revision){mutableStateOf<List<Pair<File,String>>?>(null)}
    var file by remember(revision){mutableStateOf<File?>(null)}
    var review by remember(revision,file){mutableStateOf<MiniLocalReview?>(null)}
    val rows=review?.technical
    var fullText by remember(revision,file){mutableStateOf(false)}
    var sessionSearch by remember(revision){mutableStateOf("")}
    val sessionList=rememberLazyListState()
    var query by remember(file){mutableStateOf("")}
    var loadState by remember{mutableStateOf(MiniHistoryLoadState(revision,file?.path))}
    val load=loadState.forTarget(revision,file?.path)
    val error=load.error
    fun retry(){loadState=load.retry()}
    LaunchedEffect(revision,file,load.attempt){
        loadState=load
        try{
            val target=file
            if(target==null && sessions!=null)return@LaunchedEffect
            if(target==null) sessions=withContext(Dispatchers.IO){
                val fmt=java.text.SimpleDateFormat("dd.MM.yyyy HH:mm:ss",java.util.Locale.ROOT)
                journal.readingFiles().mapNotNull{f->
                    val prefix=runCatching{f.bufferedReader().use{it.lineSequence().take(64).toList()}}.getOrNull()?:return@mapNotNull null
                    val head=prefix.firstOrNull()?:return@mapNotNull null
                    val label=when(head.substringAfter(" MODE=")){
                        "j1939pilot"->"J1939"
                        "fieldRead"->"Опрос блока"
                        "obdCan"->if(prefix.any{"OBD614_YMZ_J1939" in it})"ЯМЗ · J1939" else "Автопоиск CAN"
                        "mp3snapshot"->"Actros MP3"
                        "scaniaS6"->"Scania"
                        "wabcoTebs"->"WABCO TEBS E"
                        "btBench"->"Bluetooth · изолированный стенд"
                        "knorrTebs"->"Knorr TEBS"
                        "addressedblocked"->"Не опрашивался"
                        else->return@mapNotNull null
                    }
                    val date=head.substringAfter("UTC_EPOCH_MS=").substringBefore(' ').toLongOrNull()?:f.lastModified()
                    val selection=MiniSelectedJournalContext.selected(prefix)
                    val context=selection?.label ?: MiniSelectedJournalContext.blocked(prefix)
                    val role=selection?.ecu?.let(::miniEquipment)
                    val title=if(selection!=null)selection.make+" · "+selection.model+" · "+selection.yearLabel else label
                    val subtitle=when{
                        role!=null -> "Выбран блок · "+role.name+" "+role.mark
                        selection?.mode=="SCANIA_OEM" -> "Выбрано чтение машины"
                        else -> context
                    }
                    f to (title+"\n"+fmt.format(java.util.Date(date))+
                        (subtitle?.let{"\n$it"}.orEmpty()))
                }
            }else review=withContext(Dispatchers.IO){
                require(target.length() in 1L..AutocomLocalJournal.MAX_BYTES.toLong())
                miniSavedReading(target.readText())
            }
        }catch(e:CancellationException){throw e}
        catch(e:Exception){if(loadState==load)loadState=load.failed()}
    }
    var detail by remember(file){mutableStateOf(false)}
    if(detail && file!=null){ArchiveSignalsDialog(file){detail=false};return}
    var options by remember(file){mutableStateOf(emptyList<Pair<String,String>>())}
    var picked by remember(file){mutableStateOf<Pair<String,String>?>(null)}
    if(options.isNotEmpty()){
        val selection=picked
        val path=File(androidx.compose.ui.platform.LocalContext.current.noBackupFilesDir,"systems-1219.csv")
        var matches by remember(selection){mutableStateOf<List<String>?>(null)}
        var filter by remember(selection){mutableStateOf("")}
        LaunchedEffect(selection){
            if(selection!=null){
                matches=withContext(Dispatchers.IO){
                    try{
                        if(!path.isFile) listOf("Откройте каталог блоков и импортируйте systems.csv. Затем вернитесь к записи.")
                        else path.inputStream().use{PhoneCatalogIndex.load(it)}.find(selection.second,true).toList()
                    }catch(e:CancellationException){throw e}
                    catch(e:Exception){listOf("Ошибка чтения systems.csv. Проверьте импорт каталога.")}
                }
            }
        }
        fun previous(){if(picked!=null)picked=null else options=emptyList()}
        AlertDialog(onDismissRequest={previous()},title={Text(if(selection==null)"Выберите показание" else "Профили по сигналу")},
            text={Column{
                if(selection==null){
                    LazyColumn{items(options){pair->TextButton(onClick={picked=pair}){Text(pair.first)}}}
                }else{
                    Text(selection.first)
                    Text(selection.second+" · совпадение по функции. Модель ЭБУ и линия связи не подтверждены.",style=MaterialTheme.typography.bodySmall)
                    val found=matches
                    if(found==null)Text("Поиск…")
                    else{
                        OutlinedTextField(filter,{filter=it.take(60)},label={Text("Фильтр по тексту профиля")},singleLine=true)
                        val visible=remember(found,filter){found.filter{it.contains(filter.trim(),ignoreCase=true)}}
                        key(filter){LazyColumn{
                            if(visible.isEmpty())item{Text("Совпадений нет")}
                            items(visible){line->Text(line);HorizontalDivider()}
                        }}
                    }
                }
            }},confirmButton={TextButton(onClick={previous()}){Text("Назад")}})
        return
    }
    val selectedLabel=sessions?.firstOrNull{it.first==file}?.second.orEmpty()
    val saved=review?.saved
    if(file==null){
        val list=sessions
        MiniFullscreenDialog("История Bluetooth",{open=false}){
            Column(Modifier.fillMaxWidth().weight(1f).imePadding().padding(horizontal=16.dp,vertical=8.dp),
                verticalArrangement=Arrangement.spacedBy(10.dp)){
                when{
                    error -> {
                        Text("Не удалось открыть журнал.")
                        OutlinedButton(onClick={retry()},modifier=Modifier.fillMaxWidth()){Text("Повторить")}
                    }
                    list==null -> Text("Читаю журнал…")
                    list.isEmpty() -> Text("Нет сохранённых попыток диагностики")
                    else -> {
                        OutlinedTextField(sessionSearch,{sessionSearch=it.take(60)},modifier=Modifier.fillMaxWidth(),
                            singleLine=true,label={Text("Машина, блок или дата")})
                        val found=remember(list,sessionSearch){
                            list.filter{it.second.contains(sessionSearch.trim(),ignoreCase=true)}
                        }
                        if(found.isEmpty())Text("Совпадений нет")
                        else LazyColumn(state=sessionList,modifier=Modifier.weight(1f),
                            verticalArrangement=Arrangement.spacedBy(8.dp)){
                            items(found,key={it.first.name}){(f,label)->
                                val lines=label.lines()
                                Surface(onClick={file=f},modifier=Modifier.fillMaxWidth(),
                                    color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(14.dp)){
                                    Row(Modifier.fillMaxWidth().heightIn(min=68.dp).padding(14.dp),
                                        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                            Text(lines.first(),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                                            lines.drop(1).forEach{Text(it,style=MaterialTheme.typography.bodyMedium)}
                                        }
                                        Text("›",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        return
    }
    if(!error && saved!=null && !fullText){
        val stamp=selectedLabel.lines().getOrNull(1).orEmpty()
        MiniSavedReadingDialog(saved,stamp,{file=null},{fullText=true})
        return
    }
    fun back(){if(fullText)fullText=false else file=null}
    AlertDialog(onDismissRequest={back()},title={Text(if(fullText)"Полный отчёт" else "История Bluetooth")},text={
        Column{
            if(error){
                Text("Запись недоступна")
                OutlinedButton(onClick={retry()},modifier=Modifier.fillMaxWidth()){Text("Повторить")}
            }
            else{
                Text(selectedLabel)
                val data=rows
                if(data==null)Text("Обработка…") else {
                    if(data.first().startsWith("J1939")) TextButton(onClick={detail=true}){Text("Пересчитать по расширенной таблице")}
                    val filtered=remember(data,query){data.drop(1).filter{it.contains(query.trim(),ignoreCase=true)}}
                    OutlinedTextField(query,{query=it.take(60)},singleLine=true,label={Text("Код, параметр, PGN или SA")})
                    key(query){
                        LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                            item{Text(data.first());Text(
                                if(data.first().startsWith("Scania"))"Перерасшифровано по текущему справочнику. Сохранённые данные не изменены; активность OEM не установлена."
                                else "Архив · источник не подтверждает модель блока",style=MaterialTheme.typography.bodySmall)}
                            if(filtered.isEmpty())item{Text("Совпадений нет")}
                            items(filtered){line->
                                if(line.contains(MiniScaniaFaultReference.ambiguityTitle))
                                    Text(MiniScaniaFaultReference.ambiguityTitle,color=MaterialTheme.colorScheme.error,
                                        fontWeight=androidx.compose.ui.text.font.FontWeight.Bold)
                                Text(line)
                                val hits=remember(line){ReadingProfileMatch.links(line)}
                                if(hits.isNotEmpty()) TextButton(onClick={options=hits}){Text("Сопоставить с каталогом")}
                                HorizontalDivider()
                            }
                        }
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick={back()}){Text(if(fullText)"К блокам" else "К списку")}})
}
