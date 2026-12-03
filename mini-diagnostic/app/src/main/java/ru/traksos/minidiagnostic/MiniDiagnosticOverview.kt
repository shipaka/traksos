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
@Composable
internal fun MiniDiagnosticAreas(selected:MiniDiagnosticArea,enabled:Boolean,onSelect:(MiniDiagnosticArea)->Unit){
    MiniDiagnosticArea.entries.chunked(2).forEach{pair->
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            pair.forEach{item->
                if(item==selected) Button(onClick={onSelect(item)},enabled=enabled,modifier=Modifier.weight(1f)){Text(item.title)}
                else OutlinedButton(onClick={onSelect(item)},enabled=enabled,modifier=Modifier.weight(1f)){Text(item.title)}
            }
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

private fun MiniFaultSummary.label():String =
    TruckStandardReference.spn(key.spn)?:"Описание параметра пока не найдено"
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
    var filter by remember(vehicleKey){mutableStateOf<TruckSystem?>(null)}
    var selected by remember(vehicleKey){mutableStateOf<MiniFaultSummary?>(null)}
    var activeOnly by remember{mutableStateOf(false)}
    var page by remember(vehicleKey,filter,activeOnly,revision){mutableIntStateOf(0)}
    Text(if(report)"Сводный отчёт" else if(system!=null)"Ошибки блока" else "Общая диагностика",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    Text("Живой опрос всех блоков ещё недоступен. Ни отсутствие импортов, ни отсутствие ответа не означают, что ошибок нет.",style=MaterialTheme.typography.bodySmall)
    if(vehicleKey.isBlank()){
        Text("Укажите локальный ID машины при выборе техники, чтобы не смешивать историю двух одинаковых автомобилей.")
        return
    }
    if(failure){Text("Не удалось прочитать локальный журнал. Состояние неисправностей неизвестно.",color=MaterialTheme.colorScheme.error);return}
    val faults=loaded
    if(faults==null){LinearProgressIndicator(Modifier.fillMaxWidth());return}
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("Сохранённые ручные наблюдения · J1939",fontWeight=FontWeight.Bold)
            Text("Кодов: "+faults.size+" · активных в последнем наблюдении: "+faults.count{it.lastActive})
            Text("Сводка по доступным записям локального журнала (до 20). Даты — время сохранения наблюдений на телефоне, не время возникновения ошибки в ЭБУ.")
        }
    }
    if(faults.isEmpty()){Text("Нет сохранённых наблюдений по этой машине.");return}
    if(report){
        val lines=faults.groupBy{it.key.system}.map{(block,items)->
            MiniOemBlockLabels.display(maker,block)+": "+items.size+" кодов, "+items.count{it.lastActive}+" активных при последнем чтении"
        }
        lines.forEach{Text(it)}
        OutlinedButton(onClick={
            val summary=listOf("TrakSOS · ручные наблюдения J1939","Не результат живой диагностики.", "Сводка по сохранённому журналу (до 20 записей).")+lines
            val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,summary.joinToString("\n"))
            runCatching{context.startActivity(Intent.createChooser(intent,"Отправить сводку"))}
        },modifier=Modifier.fillMaxWidth()){Text("Отправить сводку")}
        return
    }
    if(system==null){
        Text("Фильтр по блокам",fontWeight=FontWeight.Bold)
        listOf<TruckSystem?>(null).plus(faults.map{it.key.system}.distinct()).chunked(2).forEach{pair->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                pair.forEach{item->
                    FilterChip(selected=filter==item,onClick={filter=item},label={Text(item?.let{MiniOemBlockLabels.display(maker,it)}?:"Все блоки")},modifier=Modifier.weight(1f))
                }
                if(pair.size==1)Spacer(Modifier.weight(1f))
            }
        }
    }
    FilterChip(selected=activeOnly,onClick={activeOnly=!activeOnly},label={Text("Только активные в последнем наблюдении")})
    val visible=faults.filter{(filter==null || it.key.system==filter)&&(!activeOnly||it.lastActive)}
    visible.drop(page*20).take(20).forEach{fault->
        OutlinedCard(onClick={selected=fault},modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                Text("SPN "+fault.key.spn+" / FMI "+fault.key.fmi,fontWeight=FontWeight.Bold)
                Text(fault.label())
                Text(MiniOemBlockLabels.display(maker,fault.key.system)+" · SA "+fault.key.source,style=MaterialTheme.typography.bodySmall)
                Text((if(fault.lastActive)"Активная" else "Сохранённая")+" при последнем чтении",
                    color=if(fault.lastActive)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Счётчик ЭБУ: "+(fault.ecuCount?.toString()?:"не передан")+" · чтений: "+fault.observationCount,style=MaterialTheme.typography.bodySmall)
                Text("Первое: "+date(fault.firstMs)+" · последнее: "+date(fault.lastMs),style=MaterialTheme.typography.bodySmall)
            }
        }
    }
    if(visible.size>20){
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedButton(onClick={page--},enabled=page>0,modifier=Modifier.weight(1f)){Text("Назад")}
            OutlinedButton(onClick={page++},enabled=(page+1)*20<visible.size,modifier=Modifier.weight(1f)){Text("Далее")}
        }
        Text("Страница "+(page+1)+" / "+((visible.size+19)/20),style=MaterialTheme.typography.bodySmall)
    }
    selected?.let{fault->
        AlertDialog(onDismissRequest={selected=null},title={MiniConnectionDialogTitle("SPN "+fault.key.spn+" / FMI "+fault.key.fmi)},
            text={Column(Modifier.heightIn(max=420.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(fault.label(),fontWeight=FontWeight.Bold)
                Text(MiniOemBlockLabels.display(maker,fault.key.system)+" · SA "+fault.key.source)
                Text("Характер неисправности: "+(TruckStandardReference.j1939Fmi(fault.key.fmi)?:"не расшифрован"))
                Text("Счётчик ЭБУ: "+(fault.ecuCount?.toString()?:"не передан"))
                Text("Первое сохранённое наблюдение: "+date(fault.firstMs))
                Text("Последнее сохранённое наблюдение: "+date(fault.lastMs))
                Text("Причины, проверки и решения",fontWeight=FontWeight.Bold)
                Text("Подробные рекомендации для точного блока из ТехБазы ещё не подключены. Стандартное описание FMI не является подтверждённой причиной поломки.")
            }},confirmButton={TextButton(onClick={selected=null}){Text("Закрыть")}})
    }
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
