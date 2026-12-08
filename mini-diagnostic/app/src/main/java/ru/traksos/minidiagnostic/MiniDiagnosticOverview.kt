package ru.traksos.minidiagnostic

import android.content.Context
import android.content.Intent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import java.text.DateFormat
import java.util.Date

internal enum class MiniDiagnosticArea(val title:String){
    GENERAL("Общая"), BLOCKS("По блокам"), PARAMETERS("Параметры"), REPORT("Отчёт")
}
internal fun miniDiagnosticAreaArt(item:MiniDiagnosticArea):String=when(item){
    MiniDiagnosticArea.GENERAL -> "SCAN"
    MiniDiagnosticArea.BLOCKS -> "ECU"
    MiniDiagnosticArea.PARAMETERS -> "DATA"
    MiniDiagnosticArea.REPORT -> "REPORT"
}
// Mode selection is a control, not a second gallery of illustrations.
@Composable
internal fun MiniDiagnosticAreas(selected:MiniDiagnosticArea,enabled:Boolean,onSelect:(MiniDiagnosticArea)->Unit){
    val columns=miniAdaptiveColumns()
    MiniDiagnosticArea.entries.chunked(columns).forEach{pair->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            pair.forEach{item->
                FilterChip(selected=item==selected,onClick={onSelect(item)},enabled=enabled,
                    modifier=Modifier.weight(1f).fillMaxHeight().heightIn(min=48.dp),
                    label={Text(item.title,style=MaterialTheme.typography.labelLarge)})
            }
            if(columns==2&&pair.size==1)Spacer(Modifier.weight(1f))
        }
    }
}

private fun readImportedFaults(context:Context,vehicleKey:String):List<MiniFaultObservation>{
    if(vehicleKey.isBlank())return emptyList()
    return run {
        val raw=context.getSharedPreferences("truck_offline_observations_v1",0).getString("entries","[]").orEmpty()
        require(raw.length<=400000){"Слишком большой журнал"}
        val a=JSONArray(raw)
        (0 until minOf(a.length(),20)).flatMap{i->
            val row=a.optJSONObject(i)?:return@flatMap emptyList()
            if(row.optString("vehicleKey")!=vehicleKey)return@flatMap emptyList()
            val system=TruckSystem.entries.firstOrNull{it.name==row.optString("system")}?:return@flatMap emptyList()
            val pgn=when(row.optString("protocol")){"DM1"->65226;"DM2"->65227;else->return@flatMap emptyList()}
            val sa=row.optString("source").removePrefix("SA ").toIntOrNull()?:return@flatMap emptyList()
            val hex=row.optString("rawHex")
            if(hex.length !in 12..3570 || hex.length%2!=0 || !hex.matches(Regex("[0-9A-Fa-f]+")))return@flatMap emptyList()
            val dm=TruckJ1939.decode(pgn,sa,hex.chunked(2).map{it.toInt(16).toByte()}.toByteArray())?:return@flatMap emptyList()
            MiniFaultTimeline.fromDm(vehicleKey,system,row.optString("scanId"),row.optLong("time",-1),dm)
        }
    }
}

private fun date(ms:Long)=DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(ms))

@Composable
internal fun MiniFaultOverview(vehicleKey:String,maker:String?,revision:Int,report:Boolean=false,system:TruckSystem?=null){
    val context=LocalContext.current
    var loaded by remember(vehicleKey,revision,system){mutableStateOf<List<MiniFaultSummary>?>(null)}
    var failure by remember(vehicleKey,revision,system){mutableStateOf(false)}
    LaunchedEffect(vehicleKey,revision,system){
        val result=withContext(Dispatchers.IO){runCatching{MiniFaultTimeline.summarize(readImportedFaults(context,vehicleKey),vehicleKey,system)}}
        loaded=result.getOrNull();failure=result.isFailure
    }
    var filter by remember(vehicleKey,system){mutableStateOf<TruckSystem?>(null)}
    var faultStatus by remember(vehicleKey,system){mutableStateOf(MiniObservedFaultStatus.ALL)}
    var faultQuery by remember(vehicleKey,system){mutableStateOf("")}
    var page by remember(vehicleKey,filter,faultStatus,revision,system,faultQuery){mutableIntStateOf(0)}
    Text(if(report)"Сводный отчёт" else if(system!=null)"Ошибки блока" else "Общая диагностика",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
            Text("Офлайн · сохранённые наблюдения",fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelLarge)
            Text("Живой опрос всех блоков недоступен. Отсутствие записей или ответа не подтверждает исправность.",style=MaterialTheme.typography.bodySmall)
        }
    }
    if(vehicleKey.isBlank()){
        Text("Укажите локальный ID машины при выборе техники, чтобы не смешивать историю двух одинаковых автомобилей.")
        return
    }
    if(failure){Text("Не удалось прочитать локальный журнал. Состояние неисправностей неизвестно.",color=MaterialTheme.colorScheme.error);return}
    val faults=loaded
    if(faults==null){MiniLoadingLine();return}
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("Сохранённые ручные наблюдения · J1939",fontWeight=FontWeight.Bold)
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
                Column(Modifier.weight(1f)){
                    Text(faults.size.toString(),style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
                    Text("Кодов в журнале",style=MaterialTheme.typography.labelMedium)
                }
                Column(Modifier.weight(1f)){
                    val active=faults.count{it.lastActive}
                    Text(active.toString(),style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold,
                        color=if(active>0)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
                    Text("Активных при последнем чтении",style=MaterialTheme.typography.labelMedium)
                }
            }
            Text("Сводка по доступным записям локального журнала (до 20). Даты — время сохранения наблюдений на телефоне, не время возникновения ошибки в ЭБУ.")
        }
    }
    if(faults.isEmpty()){MiniEmptyState("Записей пока нет","Нет сохранённых наблюдений по этой машине. Это не подтверждает отсутствие неисправностей.");return}
    if(report){
        val blocks=faults.groupBy{it.key.system}.entries.sortedBy{MiniOemBlockLabels.display(maker,it.key)}
        val lines=blocks.map{(block,items)->
            MiniOemBlockLabels.display(maker,block)+": "+items.size+" кодов, "+items.count{it.lastActive}+" активных при последнем чтении"
        }
        var shareFailed by remember(vehicleKey,revision,system){mutableStateOf(false)}
        Text("По блокам",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        blocks.forEach{(block,items)->
            val active=items.count{it.lastActive}
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                        MiniTileScene(miniSystemLabel(block),Modifier.size(64.dp))
                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(MiniOemBlockLabels.display(maker,block),fontWeight=FontWeight.Bold)
                            Text("Кодов: "+items.size+" · активных: "+active,
                                color=if(active>0)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    LinearProgressIndicator(progress={active.toFloat()/items.size},modifier=Modifier.fillMaxWidth(),
                        color=MaterialTheme.colorScheme.error,trackColor=MaterialTheme.colorScheme.surfaceVariant)
                    Text("Доля активных кодов в последнем наблюдении, не оценка исправности блока.",
                        style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        Button(onClick={
            val summary=listOf("TrakSOS · ручные наблюдения J1939","Не результат живой диагностики.", "Сводка по сохранённому журналу (до 20 записей).")+lines
            val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,summary.joinToString("\n"))
            shareFailed=runCatching{context.startActivity(Intent.createChooser(intent,"Отправить сводку"))}.isFailure
        },modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Отправить сводку")}
        if(shareFailed)Text("Не удалось открыть меню отправки. Отчёт остаётся в журнале.",
            color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
        return
    }
    if(system==null){
        Text("Фильтр по блокам",fontWeight=FontWeight.Bold)
        val columns=miniAdaptiveColumns()
        val blockOptions=listOf<TruckSystem?>(null)+faults.map{it.key.system}.distinct()
        blockOptions.chunked(columns).forEach{pair->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                pair.forEach{item->
                    FilterChip(selected=filter==item,onClick={filter=item},label={Text(item?.let{MiniOemBlockLabels.display(maker,it)}?:"Все блоки")},modifier=Modifier.weight(1f))
                }
                if(columns==2 && pair.size==1)Spacer(Modifier.weight(1f))
            }
        }
    }
    Text("Состояние при последнем чтении",style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold)
    val statusColumns=miniAdaptiveColumns()
    MiniObservedFaultStatus.entries.chunked(statusColumns).forEach{row->
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            row.forEach{item->
                FilterChip(selected=faultStatus==item,onClick={faultStatus=item},
                    label={Text(item.title)},modifier=Modifier.weight(1f).heightIn(min=48.dp))
            }
            if(statusColumns==2&&row.size==1)Spacer(Modifier.weight(1f))
        }
    }
    OutlinedTextField(value=faultQuery,onValueChange={faultQuery=it.take(100)},singleLine=true,
        label={Text("Код, название или SA")},modifier=Modifier.fillMaxWidth(),
        trailingIcon={if(faultQuery.isNotEmpty())TextButton(onClick={faultQuery=""}){Text("Сброс")}})
    val visible=remember(faults,filter,faultStatus,faultQuery,system,maker){
        miniFilterObservedFaults(faults,system?:filter,faultStatus,faultQuery){fault->
            val help=MiniFaultPresentation.j1939(fault.key.spn,fault.key.fmi,fault.key.system)
            help.code+" "+help.title+" "+help.meaning+" SA "+fault.key.source+" "+MiniOemBlockLabels.display(maker,fault.key.system)
        }
    }
    val safePage=miniObservedFaultPage(page,visible.size)
    Text("Найдено: "+visible.size+" из "+faults.size,style=MaterialTheme.typography.labelMedium,
        color=MaterialTheme.colorScheme.onSurfaceVariant)
    if(filter!=null||faultStatus!=MiniObservedFaultStatus.ALL||faultQuery.isNotBlank()){
        TextButton(onClick={filter=null;faultStatus=MiniObservedFaultStatus.ALL;faultQuery="";page=0},
            modifier=Modifier.heightIn(min=48.dp)){Text("Сбросить все фильтры")}
    }
    if(visible.isEmpty())MiniEmptyState("Нет совпадений","Измените фильтр. Пустая выборка не означает отсутствие неисправностей.")
    visible.drop(safePage*20).take(20).forEach{fault->
        key(fault.key){
            val help=MiniFaultPresentation.j1939(fault.key.spn,fault.key.fmi,fault.key.system,
                if(fault.lastActive)"Активная в последнем наблюдении" else "Сохранённая в последнем наблюдении")
            MiniExpandedFaultCard(help,MiniOemBlockLabels.display(maker,fault.key.system)+" · SA "+fault.key.source,extra={
                Text("История наблюдений",fontWeight=FontWeight.Bold)
                Text("Счётчик ЭБУ: "+(fault.ecuCount?.toString()?:"не передан")+" · чтений: "+fault.observationCount)
                Text("Первое: "+date(fault.firstMs)+" · последнее: "+date(fault.lastMs))
                Text("Адрес источника SA "+fault.key.source,style=MaterialTheme.typography.bodySmall)
                Text("Даты относятся к сохранённым наблюдениям, а не времени возникновения ошибки.",style=MaterialTheme.typography.bodySmall)
            })
        }
    }
    MiniReferencePager(safePage,visible.size,20){page=it}

}
@Composable
internal fun MiniOfflineKnowledgePanel(){
    var maker by remember{mutableStateOf<String?>(null)}
    var open by remember{mutableStateOf(false)}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Офлайн-база",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text("Коды и краткие расшифровки",fontWeight=FontWeight.SemiBold)
            Text("Обязательный локальный слой. Удаление недоступно. Полный подписанный пакет ТехБазы пока не интегрирован.")
            HorizontalDivider()
            Text("Советы, проверки, схемы",fontWeight=FontWeight.SemiBold)
            Text("По умолчанию с сервера. Для офлайна — отдельная загрузка по марке.")
            OutlinedButton(onClick={open=true},modifier=Modifier.fillMaxWidth()){Text(maker?:"Выбрать марку")}
            DropdownMenu(expanded=open,onDismissRequest={open=false},modifier=Modifier.heightIn(max=320.dp)){
                TruckCatalog.candidates.forEach{item->DropdownMenuItem(text={Text(item.maker)},onClick={maker=item.maker;open=false})}
            }
            Button(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Загрузить вспомогательную базу")}
            Text("Загрузка станет доступна после подключения подписанных пакетов и серверного API. Сейчас скачивание не имитируется.",style=MaterialTheme.typography.bodySmall)
        }
    }
}
