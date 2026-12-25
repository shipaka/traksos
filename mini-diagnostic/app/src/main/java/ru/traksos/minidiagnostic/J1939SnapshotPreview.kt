package ru.traksos.minidiagnostic

import android.os.SystemClock
import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import androidx.compose.runtime.*
import kotlinx.coroutines.delay

internal data class J1939SnapshotPreview(
    val route: CdpJ1939Route,
    val read: CdpJ1939ParameterRead,
    val reply: CdpJ1939ParameterReply,
    val receivedMs: Long,
    val sample: Int = 0
) {
    companion object {
        private val catalog by lazy {
            TruckSystem.values().flatMap { MiniParameterCatalog.graphs(it) }
                .flatMap { it.channels }.associateBy { it.id }
        }
    }

    fun age(now: Long): String {
        val elapsed = (now - receivedMs).coerceAtLeast(0)
        return if (elapsed < 1000) "только что" else "${elapsed / 1000} с назад"
    }

    fun body(): String = body(false)

    fun body(details: Boolean): String = when (val result = reply) {
        CdpJ1939ParameterReply.Invalid -> "Формат ответа не распознан"
        CdpJ1939ParameterReply.NoData -> "Нет данных"
        CdpJ1939ParameterReply.AdapterError -> "Ошибка адаптера"
        is CdpJ1939ParameterReply.Data -> buildString {
            val format = java.text.DecimalFormat("0.###")
            val shown = if (details) result.readings else result.readings.take(2)
            for (obs in shown) {
                appendLine("Источник 0x" + obs.source.toString(16).uppercase().padStart(2, '0'))
                obs.preciseTorque?.let { appendLine("Уточнённый момент · ${format.format(it)} % (513 + 4154)") }
                for ((id, value) in obs.values) {
                    val field = catalog[id]
                    val number = if (value == null || !value.isFinite()) "недоступно"
                        else (format.format(value) + " " + field?.unit.orEmpty()).trimEnd()
                    appendLine("${field?.title ?: id} · $number")
                    if (details) appendLine(J1939SignalDetail.describe(obs.pgn, id))
                }
            }
            if (!details && result.readings.size > 2) appendLine("Ещё источников в журнале · ${result.readings.size - 2}")
            if (result.unassociatedSources.isNotEmpty())
                appendLine("Без совпадения с DM1 · ${result.unassociatedSources.size}")
            if (result.noDataSegments > 0) appendLine("Пустых сегментов · ${result.noDataSegments}")
        }.trimEnd().ifEmpty { "Нет подтверждённых источников" }
    }
}


private val liveCatalog by lazy {
    TruckSystem.values().flatMap { MiniParameterCatalog.groups(it) }
        .flatMap { group -> group.graphs.flatMap { graph -> graph.channels.map { it.id to Triple(group.title, graph.title, it) } } }
        .toMap()
}
private val liveSpns by lazy { MiniJ1939Parameters.signals.groupBy { it.pgn to it.channel } }

internal fun j1939LiveBatch(route: CdpJ1939Route, pgn:Int, observations:List<MiniJ1939Observation>, receivedMs:Long): J1939LiveBatch {
    val values=observations.filter { it.pgn==pgn }.flatMap { observation ->
        observation.values.map { (id,value) ->
            val meta=liveCatalog[id]
            val fallback=HdSignalBindings.metadata[id]
            val key=J1939LiveKey(route.label,observation.source,pgn,id)
            val title=meta?.let { (_,graph,channel) -> if(graph==channel.title) graph else "$graph · ${channel.title}" } ?: fallback?.let{ (graph,channel,_) -> if(graph==channel) graph else "$graph · $channel" } ?: id
            J1939LiveValue(J1939LiveField(key,title,meta?.first ?: fallback?.first ?: "PGN $pgn",
                liveSpns[pgn to id]?.singleOrNull()?.spn,meta?.third?.unit ?: fallback?.third.orEmpty()),value)
        }
    }
    return J1939LiveBatch(route.label,pgn,receivedMs,values)
}
private fun liveValue(value:Double?,unit:String):String =
    if(value==null) "недоступно" else (String.format(Locale.ROOT,"%.3f",value)+" "+unit).trimEnd()
private fun liveSource(field:J1939LiveField):String =
    "${field.key.route} · источник 0x"+field.key.source.toString(16).uppercase().padStart(2,'0')+
        " · PGN ${field.key.pgn} · SPN "+(field.spn?.toString()?:"—")

@Composable
internal fun J1939SnapshotPanel(rows: List<J1939SnapshotPreview>, batches:List<J1939LiveBatch>, active:Boolean,sessionId:Long) {
    if (rows.isEmpty() && batches.isEmpty()) return
    var now by remember { mutableStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(active) {
        now=SystemClock.elapsedRealtime()
        while (active) {
            delay(1000)
            now=SystemClock.elapsedRealtime()
        }
    }
    val sessionStart=minOf(batches.firstOrNull()?.timeMs ?: Long.MAX_VALUE,rows.firstOrNull()?.receivedMs ?: Long.MAX_VALUE)
    var favorites by remember(sessionId) { mutableStateOf(emptySet<J1939LiveKey>()) }
    var selectedOnly by remember(sessionId) { mutableStateOf(false) }
    var graphs by remember(sessionId) { mutableStateOf(false) }
    var compareGraphs by remember(sessionId) { mutableStateOf(false) }
    val context=LocalContext.current
    val exportScope=rememberCoroutineScope()
    var pendingCsv by remember { mutableStateOf<String?>(null) }
    var exporting by remember { mutableStateOf(false) }
    var exportMessage by remember(sessionId) { mutableStateOf("") }
    val localCsvContract=remember { object:ActivityResultContracts.CreateDocument("text/csv"){
        override fun createIntent(context:Context,input:String):Intent =
            super.createIntent(context,input).putExtra(Intent.EXTRA_LOCAL_ONLY,true)
    } }
    val csvPicker=rememberLauncherForActivityResult(localCsvContract){ target ->
        val csv=pendingCsv
        pendingCsv=null
        if(target==null){exporting=false;exportMessage="Сохранение отменено."}
        else if(csv==null){exporting=false;exportMessage="Запись не сохранилась. Повторите экспорт."}
        else exportScope.launch {
            val success=withContext(Dispatchers.IO){runCatching{
                context.contentResolver.openOutputStream(target,"wt")?.use { out ->
                    out.write(csv.toByteArray(Charsets.UTF_8))
                } ?: error("NO_OUTPUT")
            }.isSuccess}
            exportMessage=if(success) "CSV сохранён в выбранный файл." else "Не удалось сохранить CSV. Повторите экспорт."
            exporting=false
        }
    }
    var sort by remember(sessionId) { mutableStateOf(J1939LiveSort.NAME) }
    var sortOpen by remember { mutableStateOf(false) }
    var listPage by remember(sessionId,sort,selectedOnly) { mutableIntStateOf(0) }
    var rawExpanded by remember(sessionId) { mutableStateOf(false) }
    val series=remember(batches,sort){ J1939LiveHistory.sorted(J1939LiveHistory.series(batches),sort) }
    val shown=if(selectedOnly)series.filter { it.field.key in favorites } else series
    val latest=rows.lastOrNull()
    if(batches.lastOrNull()?.pairedCycle!=null) {
        Text("Топливо и воздух · цикл ${batches.last().pairedCycle} из 5 · до 10 последовательных ответов")
        Text("Запросы не одновременные. Сравнение по времени получения, только одинаковые адреса источников.")
    } else if(latest!=null && latest.sample>0) Text("Серия · ${latest.sample} из 5 · ${latest.route.label}")
    else Text("Разовый снимок · повторного опроса нет")
    Text(if(active) "Предварительные значения из полученных ответов" else "Чтение завершено или прервано. Показаны сохранённые значения, не текущие.",
        style=MaterialTheme.typography.bodySmall)
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        FilterChip(selected=!selectedOnly,onClick={selectedOnly=false},label={Text("Все · ${series.size}")})
        FilterChip(selected=selectedOnly,onClick={selectedOnly=true},label={Text("Избранное · ${favorites.size}")})
    }
    Box {
        OutlinedButton(onClick={sortOpen=true}){Text("Сортировка: ${sort.title}")}
        DropdownMenu(expanded=sortOpen,onDismissRequest={sortOpen=false}){
            J1939LiveSort.entries.forEach { option ->
                DropdownMenuItem(text={Text(option.title)},onClick={sort=option;sortOpen=false})
            }
        }
    }
    OutlinedButton(onClick={graphs=!graphs},enabled=favorites.isNotEmpty(),modifier=Modifier.fillMaxWidth()){
        Text(if(graphs) "Скрыть графики" else "Графики избранных")
    }
    if(graphs){
        val picked=series.filter{it.field.key in favorites}
        if(picked.isEmpty()) Text("Выберите параметры в списке.")
        else {
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                FilterChip(selected=!compareGraphs,onClick={compareGraphs=false},label={Text("По отдельности")})
                FilterChip(selected=compareGraphs,onClick={compareGraphs=true},label={Text("Сравнить")})
            }
            if(compareGraphs){
                Text("Общая шкала времени. На одном графике только совпадающие маршрут, источник и единица. Разные единицы — по отдельности.",style=MaterialTheme.typography.bodySmall)
                J1939LiveHistory.comparisonGroups(picked).forEach { group ->
                    if(group.size==1)J1939LivePlot(group.single(),sessionStart,batches.last().timeMs)
                    else J1939LiveComparisonPlot(group,sessionStart,batches.last().timeMs)
                }
            }else picked.forEach { J1939LivePlot(it,sessionStart,batches.last().timeMs) }
        }
    }
    OutlinedButton(onClick={
        val csv=J1939LiveHistory.retainedCsv(shown,sessionStart)
        if(csv.toByteArray(Charsets.UTF_8).size>2_097_152)exportMessage="Слишком большой файл. Выберите меньше параметров."
        else {
            pendingCsv=csv;exporting=true;exportMessage=""
            runCatching{csvPicker.launch("traksos-j1939-parameters-${System.currentTimeMillis()}.csv")}.onFailure{
                pendingCsv=null;exporting=false;exportMessage="Не удалось открыть сохранение файла."
            }
        }
    },enabled=!active && shown.isNotEmpty() && !exporting,modifier=Modifier.fillMaxWidth()){
        Text(if(selectedOnly) "Сохранить избранные параметры в CSV" else "Сохранить параметры в CSV")
    }
    Text("Сохраняются только полученные отсчёты и пропуски в пределах последних ${J1939LiveHistory.CAPACITY} ответов. Интернет не нужен.",style=MaterialTheme.typography.bodySmall)
    if(exportMessage.isNotEmpty())Text(exportMessage,style=MaterialTheme.typography.bodySmall)
    if(shown.isEmpty()) Text(if(selectedOnly) "Нет избранных параметров" else "Нет подтверждённых параметров")
    val pageSize=40
    val currentPage=listPage.coerceAtMost(((shown.size-1).coerceAtLeast(0))/pageSize)
    if(shown.size>pageSize) {
        Text("Параметры ${currentPage*pageSize+1}–${minOf((currentPage+1)*pageSize,shown.size)} из ${shown.size}")
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick={listPage=currentPage-1},enabled=currentPage>0){Text("Назад")}
            TextButton(onClick={listPage=currentPage+1},enabled=(currentPage+1)*pageSize<shown.size){Text("Далее")}
        }
    }
    shown.drop(currentPage*pageSize).take(pageSize).forEach { signal ->
        val field=signal.field
        val point=signal.latest
        val value=point?.value
        Column(Modifier.fillMaxWidth().padding(vertical=4.dp)){
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Text(field.title,Modifier.weight(1f),fontWeight=FontWeight.SemiBold)
                TextButton(onClick={
                    favorites=if(field.key in favorites)favorites-field.key else favorites+field.key
                }){Text(if(field.key in favorites)"Убрать ★" else "В избранное")}
            }
            Text(liveValue(value,field.unit),style=MaterialTheme.typography.titleMedium)
            Text(liveSource(field),style=MaterialTheme.typography.labelSmall)
            if(point!=null)Text("Отсчёт +${(point.timeMs-sessionStart).coerceAtLeast(0)} мс"+
                (if(active)" · ${(now-point.timeMs).coerceAtLeast(0)/1000} с назад" else ""),style=MaterialTheme.typography.labelSmall)
        }
        HorizontalDivider()
    }
    // Failures and association status remain visible in every list mode, while
    // the raw readout never defeats the "Избранное" filter unless requested.
    val latestRows=rows.distinctByLast { it.route to it.read }.asReversed()
    for(row in latestRows){
        val status=when(val reply=row.reply){
            CdpJ1939ParameterReply.Invalid -> "Формат ответа не распознан"
            CdpJ1939ParameterReply.NoData -> "Нет данных"
            CdpJ1939ParameterReply.AdapterError -> "Ошибка адаптера"
            is CdpJ1939ParameterReply.Data -> listOfNotNull(
                "Нет подтверждённых источников".takeIf{reply.readings.isEmpty()},
                "Без совпадения с DM1: ${reply.unassociatedSources.size}".takeIf{reply.unassociatedSources.isNotEmpty()},
                "Пустых сегментов: ${reply.noDataSegments}".takeIf{reply.noDataSegments>0}
            ).joinToString(" · ")
        }
        if(status.isNotBlank())Text("${row.route.label} · PGN ${row.read.pgn}: $status",
            style=MaterialTheme.typography.bodySmall)
    }
    if(latestRows.isNotEmpty())TextButton(onClick={rawExpanded=!rawExpanded}){
        Text(if(rawExpanded)"Скрыть исходные ответы и формулы" else "Исходные ответы и формулы")
    }
    if(rawExpanded)for (row in latestRows) {
        key(row.route,row.read){
            var details by remember { mutableStateOf(false) }
            val body = remember(row, details) { row.body(details) }
            if (row.reply is CdpJ1939ParameterReply.Data && row.reply.readings.isNotEmpty()) {
                TextButton(onClick = { details = !details }) {
                    Text(if (details) "Свернуть · PGN ${row.read.pgn}" else "Все источники и формулы · PGN ${row.read.pgn}")
                }
                if (details) Text("Расчёт Mini для J1939. Байты считаются с 1. Недоступные коды не пересчитываются.")
            }
            Text("${row.read.title} · PGN ${row.read.pgn} · ${row.age(now)}\n$body")
        }
    }
}
private fun <T,K> List<T>.distinctByLast(key:(T)->K):List<T> = asReversed().distinctBy(key).asReversed()

@Composable
private fun J1939LivePlot(series:J1939LiveSeries,from:Long,last:Long){
    val numbers=series.points.mapNotNull{it.value}
    val lower=numbers.minOrNull()?:0.0
    val upper=numbers.maxOrNull()?:1.0
    val margin=max((upper-lower)*0.12,max(abs(upper)*0.005,0.01))
    val lo=lower-margin;val hi=upper+margin
    val to=max(from+1000L,last)
    val color=MaterialTheme.colorScheme.primary
    val grid=MaterialTheme.colorScheme.outlineVariant
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(series.field.title,fontWeight=FontWeight.Bold)
            Text(liveSource(series.field),style=MaterialTheme.typography.labelSmall)
            Text("Единица: "+series.field.unit.ifBlank{"не указана"})
            if(numbers.isEmpty())Text("Нет доступных отсчётов")
            else {
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Column(Modifier.height(112.dp),verticalArrangement=Arrangement.SpaceBetween){
                        Text(liveValue(hi,""),style=MaterialTheme.typography.labelSmall)
                        Text(liveValue(lo,""),style=MaterialTheme.typography.labelSmall)
                    }
                    Canvas(Modifier.weight(1f).height(112.dp)){
                        for(i in 0..4){
                            val y=size.height*i/4
                            val x=size.width*i/4
                            drawLine(grid,Offset(0f,y),Offset(size.width,y),1.dp.toPx())
                            drawLine(grid,Offset(x,0f),Offset(x,size.height),1.dp.toPx())
                        }
                        fun pt(p:J1939LivePoint)=Offset(((p.timeMs-from).toDouble()/(to-from)*size.width).toFloat(),
                            ((hi-p.value!!)/(hi-lo)*size.height).toFloat())
                        series.points.zipWithNext().filter{J1939LiveHistory.numericUnit(series.field.unit) &&
                            J1939LiveHistory.connects(it.first,it.second)}.forEach{
                            drawLine(color,pt(it.first),pt(it.second),2.dp.toPx())
                        }
                        series.points.filter{it.value!=null}.forEach{drawCircle(color,3.dp.toPx(),pt(it))}
                    }
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                    Text("+0 мс",style=MaterialTheme.typography.labelSmall)
                    Text("+${to-from} мс",style=MaterialTheme.typography.labelSmall)
                }
                if(numbers.size==1)Text("Один отсчёт. Линия не строится.")
                else if(!J1939LiveHistory.numericUnit(series.field.unit))Text("Дискретные/неопределённые единицы: только точки.")
            }
            if(series.points.any{it.value==null} || series.points.zipWithNext().any{!J1939LiveHistory.connects(it.first,it.second)})
                Text("Разрыв означает отсутствие данных или интервал более 2,5 с. Не ноль.",style=MaterialTheme.typography.bodySmall)
        }
    }
}

// Compatible measured series share one scale and timing; samples of each series
// retain their own timestamps. No resampling, zero-fill or cross-gap joins.
@Composable
private fun J1939LiveComparisonPlot(series: List<J1939LiveSeries>, from:Long,last:Long){
    val numbers=series.flatMap{it.points.mapNotNull{p->p.value}}
    val lower=numbers.minOrNull()?:0.0
    val upper=numbers.maxOrNull()?:1.0
    val margin=max((upper-lower)*0.12,max(abs(upper)*0.005,0.01))
    val lo=lower-margin;val hi=upper+margin
    val to=max(from+1000L,last)
    val scheme=MaterialTheme.colorScheme
    val colors=listOf(scheme.primary,scheme.tertiary,scheme.secondary,
        androidx.compose.ui.graphics.Color(0xFFBB7500),androidx.compose.ui.graphics.Color(0xFF008C75),
        androidx.compose.ui.graphics.Color(0xFFB05EAE))
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("Сравнение · ${series.first().field.unit}",fontWeight=FontWeight.Bold)
            Text(liveSource(series.first().field).substringBefore(" · PGN"),style=MaterialTheme.typography.labelSmall)
            series.forEachIndexed { index,item ->
                Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Canvas(Modifier.size(18.dp)){drawCircle(colors[index],5.dp.toPx())}
                    Column(Modifier.weight(1f)){
                        Text("${index+1}. ${item.field.title}",fontWeight=FontWeight.SemiBold)
                        Text("PGN ${item.field.key.pgn} · SPN ${item.field.spn?:"—"} · ${liveValue(item.latest?.value,item.field.unit)}",style=MaterialTheme.typography.labelSmall)
                    }
                }
            }
            if(numbers.isEmpty())Text("Нет доступных отсчётов")
            else {
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Column(Modifier.height(160.dp),verticalArrangement=Arrangement.SpaceBetween){
                        Text(liveValue(hi,""),style=MaterialTheme.typography.labelSmall)
                        Text(liveValue(lo,""),style=MaterialTheme.typography.labelSmall)
                    }
                    Canvas(Modifier.weight(1f).height(160.dp)){
                        for(i in 0..4){
                            val y=size.height*i/4;val x=size.width*i/4
                            drawLine(scheme.outlineVariant,Offset(0f,y),Offset(size.width,y),1.dp.toPx())
                            drawLine(scheme.outlineVariant,Offset(x,0f),Offset(x,size.height),1.dp.toPx())
                        }
                        fun pt(p:J1939LivePoint)=Offset(((p.timeMs-from).toDouble()/(to-from)*size.width).toFloat(),
                            ((hi-p.value!!)/(hi-lo)*size.height).toFloat())
                        series.forEachIndexed { index,item ->
                            item.points.zipWithNext().filter{J1939LiveHistory.connects(it.first,it.second)}.forEach{
                                drawLine(colors[index],pt(it.first),pt(it.second),2.dp.toPx())
                            }
                            item.points.filter{it.value!=null}.forEach{drawCircle(colors[index],3.dp.toPx(),pt(it))}
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                    Text("+0 мс",style=MaterialTheme.typography.labelSmall)
                    Text("+${to-from} мс",style=MaterialTheme.typography.labelSmall)
                }
                if(series.any{it.points.count{p->p.value!=null}==1})Text("Один отсчёт — только точка, без линии.")
                if(series.any{it.points.any{p->p.value==null} || it.points.zipWithNext().any{pair->!J1939LiveHistory.connects(pair.first,pair.second)}})
                    Text("Разрывы — пропуск данных или интервал более 2,5 с. Не ноль.",style=MaterialTheme.typography.bodySmall)
            }
        }
    }
}
