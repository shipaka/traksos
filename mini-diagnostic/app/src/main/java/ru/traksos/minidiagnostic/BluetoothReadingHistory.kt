package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import androidx.compose.ui.text.style.TextOverflow
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale

@Composable
internal fun BluetoothArchiveFields(enabled:Boolean){
    var expanded by remember { mutableStateOf(false) }
    OutlinedButton(onClick={expanded=true},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
        Text("J1939 · справочник 1 384 полей")
    }
    if(expanded)ArchiveSignalsDialog(null){expanded=false}
}

@Composable
internal fun BluetoothReadingHistory(journal:AutocomLocalJournal,revision:Long,enabled:Boolean){
    var sessions by remember(revision){mutableStateOf<List<MiniHistorySession>?>(null)}
    var unreadable by remember(revision){mutableIntStateOf(0)}
    var load by remember(revision){mutableStateOf(MiniHistoryLoadState(revision,null))}
    var all by remember(revision){mutableStateOf(false)}
    var selected by remember(revision){mutableStateOf<MiniHistorySession?>(null)}
    LaunchedEffect(revision,load.attempt){
        try{
            val result=withContext(Dispatchers.IO){
                val fmt=SimpleDateFormat("dd.MM.yyyy HH:mm:ss",Locale.ROOT)
                var failed=0
                val rows=journal.readingFiles().mapNotNull{file->
                    ensureActive()
                    try{miniHistorySession(file,fmt)}
                    catch(e:CancellationException){throw e}
                    catch(_:Exception){failed++;null}
                }.sortedByDescending{it.started}
                rows to failed
            }
            sessions=result.first
            unreadable=result.second
        }catch(e:CancellationException){throw e}
        catch(_:Exception){load=load.failed()}
    }
    val list=sessions
    when{
        load.error -> Text("Не удалось открыть историю на телефоне.")
        list==null -> Text("Загружаем историю…")
        list.isEmpty() && unreadable==0 -> MiniEmptyState("Диагностик пока нет","После проверки машины здесь появится запись с датой и результатом.")
        else -> {
            list.take(3).forEach{row->key(row.file){HistoryCard(row,enabled){selected=row}}}
            if(list.size>3){
                OutlinedButton(onClick={all=true},enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                    Text("Все диагностики · "+list.size)
                }
                if(all)HistoryList(list,{all=false}){selected=it}
            }
        }
    }
    if(load.error || unreadable>0){
        if(unreadable>0)Text("Не удалось прочитать записей · $unreadable")
        TextButton(onClick={sessions=null;unreadable=0;load=load.retry()},enabled=enabled){Text("Повторить")}
    }
    selected?.let{row->key(revision,row.file){HistorySession(row,revision){selected=null}}}
}

@Composable
private fun HistoryCard(row:MiniHistorySession,enabled:Boolean,select:()->Unit){
    OutlinedCard(onClick=select,enabled=enabled,modifier=Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().heightIn(min=68.dp).padding(horizontal=14.dp,vertical=10.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                Text(row.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold,
                    maxLines=2,overflow=TextOverflow.Ellipsis)
                Text(row.stamp,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                if(row.detail.isNotBlank())Text(row.detail,style=MaterialTheme.typography.bodySmall,
                    maxLines=2,overflow=TextOverflow.Ellipsis)
            }
            Text("›",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun HistoryList(list:List<MiniHistorySession>,back:()->Unit,select:(MiniHistorySession)->Unit){
    var query by remember{mutableStateOf("")}
    var page by remember(query){mutableIntStateOf(0)}
    val result=remember(list,query){miniHistoryMatches(list,query)}
    val current=page.coerceIn(0,miniReferenceLastPage(result.size,MINI_HISTORY_PAGE))
    val scroll=rememberLazyListState()
    LaunchedEffect(query,current){scroll.scrollToItem(0)}
    MiniFullscreenDialog("Все диагностики",back){
        LazyColumn(state=scroll,modifier=Modifier.fillMaxWidth().weight(1f),contentPadding=PaddingValues(16.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            item{
                OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),singleLine=true,
                    label={Text("Машина, блок или дата")},
                    trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
            }
            if(result.isEmpty())item{Text("Совпадений нет. Измените запрос.")}
            items(result.drop(current*MINI_HISTORY_PAGE).take(MINI_HISTORY_PAGE),key={it.file.name}){row->
                HistoryCard(row,true){select(row)}
            }
            item{MiniReferencePager(current,result.size,MINI_HISTORY_PAGE){page=it}}
        }
    }
}

@Composable
private fun HistorySession(row:MiniHistorySession,revision:Long,back:()->Unit){
    var load by remember{mutableStateOf(MiniHistoryLoadState(revision,row.file.path))}
    var result by remember{mutableStateOf<Pair<MiniLocalReview,List<MiniHistoryBlock>>?>(null)}
    var report by remember{mutableStateOf(false)}
    LaunchedEffect(load.attempt){
        try{
            result=withContext(Dispatchers.IO){
                require(row.file.length() in 1L..AutocomLocalJournal.MAX_BYTES.toLong())
                val log=row.file.readText()
                val review=miniSavedReading(log)
                val blocks=if(review.saved==null)miniHistoryBlocks(log) else emptyList()
                val details=if(review.saved==null && blocks.isEmpty())miniHistoryDetails(log) else emptyList()
                review.copy(technical=review.technical+details) to blocks
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){load=load.failed()}
    }
    val loaded=result
    if(loaded==null){
        MiniScrollableDialog("Запись диагностики",back){
            Text(row.title,fontWeight=FontWeight.Bold)
            Text(row.stamp)
            if(load.error){
                Text("Не удалось прочитать запись.")
                OutlinedButton(onClick={load=load.retry()}){Text("Повторить")}
            }else MiniLoadingLine()
        }
        return
    }
    val (review,blocks)=loaded
    val saved=review.saved
    when{
        saved!=null -> MiniSavedReadingDialog(saved,row.stamp,back,{report=true})
        blocks.isNotEmpty() -> HistoryBlocks(row,blocks,back){report=true}
        else -> HistoryReport(row,review.technical,back)
    }
    if(report)HistoryReport(row,review.technical){report=false}
}

@Composable
private fun HistoryBlocks(row:MiniHistorySession,blocks:List<MiniHistoryBlock>,back:()->Unit,report:()->Unit){
    var selected by remember{mutableStateOf<MiniHistoryBlock?>(null)}
    var page by remember{mutableIntStateOf(0)}
    val block=selected
    val listSize=if(block==null)MINI_HISTORY_PAGE else 4
    var query by remember(block){mutableStateOf("")}
    val matches=remember(block,query){
        block?.codes.orEmpty().filter{query.isBlank() || it.code.contains(query.trim(),true) ||
            it.title.contains(query.trim(),true) || it.meaning.contains(query.trim(),true)}
    }
    val count=if(block==null)blocks.size else matches.size
    var blockPage by remember(block,query){mutableIntStateOf(0)}
    val current=if(block==null)page else blockPage
    val scroll=rememberLazyListState()
    val codes=rememberLazyListState()
    LaunchedEffect(page){scroll.scrollToItem(0)}
    LaunchedEffect(block,blockPage,query){if(block!=null)codes.scrollToItem(0)}
    MiniFullscreenDialog(if(block==null)"Коды по блокам" else "Коды из истории",
        {if(block==null)back() else selected=null}){
        LazyColumn(state=if(block==null)scroll else codes,modifier=Modifier.fillMaxWidth().weight(1f),
            contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            item{
                Text(row.title,fontWeight=FontWeight.Bold)
                Text(row.stamp,style=MaterialTheme.typography.bodyMedium)
                if(row.detail.isNotBlank())Text(row.detail)
                if(block!=null)Text(block.title,style=MaterialTheme.typography.titleLarge)
                Text("Только коды из записи. Список может быть неполным. Название блока требует сверки.",
                    style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(block==null){
                items(blocks.drop(current*listSize).take(listSize)){group->
                    MiniSettingsAction(group.title+" · "+group.codes.size,group.source,true){
                        selected=group
                    }
                }
            }else{
                if(block.codes.size>listSize)item{
                    OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),singleLine=true,
                        label={Text("Код или описание")},
                        trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
                }
                if(matches.isEmpty())item{Text("Совпадений нет. Измените запрос.")}
                items(matches.drop(current*listSize).take(listSize)){help->
                    MiniExpandedFaultCard(help,block.title+" · "+block.source)
                }
            }
            item{MiniReferencePager(current,count,listSize){if(block==null)page=it else blockPage=it}}
            if(block==null)item{
                TextButton(onClick=report,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Полный отчёт")}
            }
        }
    }
}

@Composable
private fun HistoryReport(row:MiniHistorySession,data:List<String>,back:()->Unit){
    val file=row.file
    var query by remember{mutableStateOf("")}
    var page by remember(query){mutableIntStateOf(0)}
    val list=rememberLazyListState()
    val header=data.firstOrNull().orEmpty()
    val filtered=remember(data,query){data.drop(1).filter{it.contains(query.trim(),ignoreCase=true)}}
    LaunchedEffect(query,page){list.scrollToItem(0)}
    var detail by remember(file){mutableStateOf(false)}
    if(detail){ArchiveSignalsDialog(file){detail=false}}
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
    }
    MiniFullscreenDialog("Отчёт диагностики",back){
        LazyColumn(state=list,modifier=Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            item{
                Text(row.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                Text(row.stamp,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
                if(header.isNotBlank() && header!=row.title)Text(header,modifier=Modifier.padding(top=8.dp))
                Text(if(header.startsWith("Scania"))"Использован текущий справочник. Активность кодов не установлена."
                    else "Данные на момент проверки. Модель блока требует сверки.",style=MaterialTheme.typography.bodySmall)
            }
            if(data.size>5 || data.any{it.length>250})item{
                OutlinedTextField(query,{query=it.take(60)},modifier=Modifier.fillMaxWidth(),singleLine=true,
                    label={Text("Код, параметр, PGN или SA")},
                    trailingIcon={if(query.isNotEmpty())TextButton(onClick={query=""}){Text("Сброс")}})
            }
            if(filtered.isEmpty() && query.isNotBlank())item{Text("Совпадений нет")}
            items(filtered.drop(page*MINI_HISTORY_PAGE).take(MINI_HISTORY_PAGE)){line->
                if(line.contains(MiniScaniaFaultReference.ambiguityTitle))
                    Text(MiniScaniaFaultReference.ambiguityTitle,color=MaterialTheme.colorScheme.error,fontWeight=FontWeight.Bold)
                val longLine=line.length>300 || line.count{it=='\n'}>4
                var expanded by remember(line,query){mutableStateOf(false)}
                if(longLine && query.isBlank()){
                    Text(line,maxLines=if(expanded)Int.MAX_VALUE else 4,overflow=TextOverflow.Ellipsis)
                    TextButton(onClick={expanded=!expanded}){Text(if(expanded)"Свернуть" else "Показать полностью")}
                }else Text(line)
                val hits=remember(line){ReadingProfileMatch.links(line)}
                if(hits.isNotEmpty())TextButton(onClick={options=hits}){Text("Сопоставить с каталогом")}
                HorizontalDivider(Modifier.padding(top=8.dp))
            }
            item{MiniReferencePager(page,filtered.size,MINI_HISTORY_PAGE){page=it}}
            if(header.startsWith("J1939"))item{
                TextButton(onClick={detail=true}){Text("Пересчитать по расширенной таблице")}
            }
        }
    }
}
