package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
    var rows by remember(file){mutableStateOf<List<String>?>(null)}
    var query by remember(file){mutableStateOf("")}
    var error by remember(file){mutableStateOf(false)}
    LaunchedEffect(revision,file){
        try{
            val target=file
            if(target==null) sessions=withContext(Dispatchers.IO){
                val fmt=java.text.SimpleDateFormat("dd.MM.yyyy HH:mm:ss",java.util.Locale.ROOT)
                journal.readingFiles().mapNotNull{f->
                    val prefix=runCatching{f.bufferedReader().use{it.lineSequence().take(64).toList()}}.getOrNull()?:return@mapNotNull null
                    val head=prefix.firstOrNull()?:return@mapNotNull null
                    val label=when(head.substringAfter(" MODE=")){
                        "j1939pilot"->"J1939"
                        "mp3snapshot"->"Actros MP3"
                        "scaniaS6"->"Scania"
                        "wabcoTebs"->"WABCO TEBS E"
                        "btBench"->"Bluetooth · изолированный стенд"
                        "knorrTebs"->"Knorr TEBS"
                        "addressedblocked"->"Не опрашивался"
                        else->return@mapNotNull null
                    }
                    val date=head.substringAfter("UTC_EPOCH_MS=").substringBefore(' ').toLongOrNull()?:f.lastModified()
                    val context=MiniSelectedJournalContext.selected(prefix)?.label
                        ?: MiniSelectedJournalContext.blocked(prefix)
                    f to (label+" · "+fmt.format(java.util.Date(date))+
                        (context?.let{"\nВыбор: $it"}.orEmpty()))
                }
            }else rows=withContext(Dispatchers.IO){
                require(target.length() in 1L..AutocomLocalJournal.MAX_BYTES.toLong())
                BluetoothReadingReview.rows(target.readText())
            }
        }catch(e:CancellationException){throw e}
        catch(e:Exception){error=true}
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
    fun back(){if(file==null)open=false else file=null}
    AlertDialog(onDismissRequest={back()},title={Text("История Bluetooth")},text={
        Column{
            if(error) Text("Запись недоступна")
            else if(file==null){
                val list=sessions
                if(list==null)Text("Читаю журнал…")
                else if(list.isEmpty())Text("Нет сохранённых попыток диагностики")
                else LazyColumn{items(list){(f,label)->TextButton(onClick={file=f}){Text(label)}}}
            }else{
                Text(sessions?.firstOrNull{it.first==file}?.second.orEmpty())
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
    },confirmButton={TextButton(onClick={back()}){Text(if(file==null)"Закрыть" else "К списку")}})
}
