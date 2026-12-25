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

private fun readImportedSnapshots(context:Context,vehicleKey:String):List<MiniDmSnapshot> =
    MiniTruckObservationStore(context).read().getOrThrow().mapNotNull{MiniDmObservationHistory.snapshot(it,vehicleKey)}
        .distinctBy{it.scanId}

private fun date(ms:Long)=DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(ms))

@Composable
internal fun MiniFaultOverview(vehicleKey:String,maker:String?,revision:Int,report:Boolean=false,system:TruckSystem?=null,
                      reader:@Composable ()->Unit = {}){
    val context=LocalContext.current
    var loaded by remember(vehicleKey,revision,system){mutableStateOf<List<MiniDmSnapshot>?>(null)}
    var failure by remember(vehicleKey,revision,system){mutableStateOf(false)}
    LaunchedEffect(vehicleKey,revision,system){
        val result=withContext(Dispatchers.IO){runCatching{readImportedSnapshots(context,vehicleKey).filter{system==null||it.system==system}}}
        loaded=result.getOrNull();failure=result.isFailure
    }
    Text(if(report)"Сводный отчёт" else if(system!=null)"Ошибки блока" else "Общая диагностика",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    reader()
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
    val snapshots=loaded
    if(snapshots==null){MiniLoadingLine();return}
    val faults=remember(snapshots,vehicleKey,system){
        MiniFaultTimeline.summarize(snapshots.flatMap{MiniFaultTimeline.fromDm(it.vehicleKey,it.system,it.scanId,it.atMs,it.dm)},vehicleKey,system)
    }
    if(snapshots.isNotEmpty()){
        var tools by remember(vehicleKey,system,report){mutableStateOf(false)}
        WorkshopDisclosure(if(system==null)"Карта блоков и сравнение" else "До и после ремонта",tools){tools=!tools}
        if(tools){
            if(system==null)MiniHistoricalBlockMap(snapshots,maker)
            MiniBeforeAfterPanel(snapshots,maker)
        }
    }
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
                    Text("Активных в последнем наблюдении кода",style=MaterialTheme.typography.labelMedium)
                }
            }
            Text("Сводка по доступным записям локального журнала (до 200). Даты — время сохранения наблюдений на телефоне, не время возникновения ошибки в ЭБУ.")
        }
    }
    if(faults.isEmpty()){
        MiniEmptyState(if(snapshots.isEmpty())"Записей пока нет" else "Нет расшифрованных кодов в сохранённых ответах",
            "Отсутствие кодов в журнале не подтверждает исправность всей машины.");return
    }
    if(report){
        val blocks=remember(faults){miniRecordedBlocks(faults)}
        var focus by remember(vehicleKey,revision){mutableStateOf<TruckSystem?>(null)}
        blocks.firstOrNull{it.key==focus}?.let { entry ->
            MiniFullscreenDialog(MiniOemBlockLabels.display(maker,entry.key),{focus=null}){
                Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
                    verticalArrangement=Arrangement.spacedBy(10.dp)){
                    Text("Журнал J1939 · последнее наблюдение каждого кода",fontWeight=FontWeight.Bold)
                    MiniRecordedCodes(entry.value,vehicleKey,maker,revision,entry.key)
                }
            }
        }
        val lines=blocks.map{(block,items)->
            MiniOemBlockLabels.display(maker,block)+": "+items.size+" кодов, "+items.count{it.lastActive}+" активных в последнем наблюдении кода"
        }
        var shareFailed by remember(vehicleKey,revision,system){mutableStateOf(false)}
        Text("По блокам",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
        Text("Активность указана на момент последнего наблюдения каждого кода.",style=MaterialTheme.typography.bodySmall)
        blocks.forEach{(block,items)->
            val active=items.count{it.lastActive}
            OutlinedCard(onClick={focus=block},modifier=Modifier.fillMaxWidth()){
                Row(Modifier.fillMaxWidth().padding(12.dp),horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    MiniTileScene(miniSystemLabel(block),Modifier.size(48.dp))
                    Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
                        Text(MiniOemBlockLabels.display(maker,block),fontWeight=FontWeight.Bold)
                        Text("Активные · "+active+"   Сохранённые · "+(items.size-active),
                            color=if(active>0)MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("Последняя запись · "+date(items.maxOf{it.lastMs}),style=MaterialTheme.typography.bodySmall)
                        Text("Открыть коды · "+items.size+"  ›",color=MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }
        Button(onClick={
            val summary=listOf("TrakSOS · ручные наблюдения J1939","Не результат живой диагностики.", "Сводка по сохранённому журналу (до 200 записей).")+lines
            val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,summary.joinToString("\n"))
            shareFailed=runCatching{context.startActivity(Intent.createChooser(intent,"Отправить сводку"))}.isFailure
        },modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Отправить сводку")}
        if(shareFailed)Text("Не удалось открыть меню отправки. Отчёт остаётся в журнале.",
            color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
        return
    }
    MiniRecordedCodes(faults,vehicleKey,maker,revision,system)
}

@Composable
private fun MiniRecordedCodes(faults:List<MiniFaultSummary>,vehicleKey:String,maker:String?,revision:Int,system:TruckSystem?){
    var filter by remember(vehicleKey,system){mutableStateOf<TruckSystem?>(null)}
    var faultStatus by remember(vehicleKey,system){mutableStateOf(MiniObservedFaultStatus.ALL)}
    var faultQuery by remember(vehicleKey,system){mutableStateOf("")}
    var page by remember(vehicleKey,filter,faultStatus,revision,system,faultQuery){mutableIntStateOf(0)}
    if(system==null){
        val options=remember(faults){faults.map{it.key.system}.distinct()}
        var choose by remember{mutableStateOf(false)}
        OutlinedButton(onClick={choose=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(filter?.let{MiniOemBlockLabels.display(maker,it)}?:"Все блоки · "+options.size)
        }
        if(choose)MiniSelectionDialog("Фильтр по блокам",options,filter,{MiniOemBlockLabels.display(maker,it)},
            onSelect={filter=it;choose=false},onClose={choose=false})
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
        label={Text("Код, название или SA")},supportingText={Text("Например, SPN 190 FMI 3 или SA 0x0B")},modifier=Modifier.fillMaxWidth(),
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
            MiniExpandedFaultCard(help,MiniOemBlockLabels.display(maker,fault.key.system)+" · "+miniSourceDisplay(fault.key.source),extra={
                Text("История наблюдений",fontWeight=FontWeight.Bold)
                Text("Счётчик ЭБУ: "+(fault.ecuCount?.toString()?:"не передан")+" · чтений: "+fault.observationCount)
                Text("Первое: "+date(fault.firstMs)+" · последнее: "+date(fault.lastMs))
                Text("Адрес источника · "+miniSourceDisplay(fault.key.source),style=MaterialTheme.typography.bodySmall)
                Text("Даты относятся к сохранённым наблюдениям, а не времени возникновения ошибки.",style=MaterialTheme.typography.bodySmall)
            })
        }
    }
    MiniReferencePager(safePage,visible.size,20){page=it}

}
@Composable
private fun MiniHistoricalBlockMap(snapshots:List<MiniDmSnapshot>,maker:String?){
    var expanded by remember{mutableStateOf(false)}
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){
            val groups=snapshots.groupBy{it.system}
            Text("Доступность блоков",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text("Исторический ответ: "+groups.size+" систем. Живая связь с блоками не установлена.",style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){Text(if(expanded)"Свернуть карту" else "Показать карту")}
            if(expanded)TruckSystem.entries.filter{it!=TruckSystem.UNKNOWN}.forEach{block->
                val latest=groups[block]?.maxByOrNull{it.atMs}
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    Text(MiniOemBlockLabels.display(maker,block),modifier=Modifier.weight(1f),fontWeight=FontWeight.Medium)
                    Text(if(latest==null)"Не проверен" else "Был ответ · SA "+latest.dm.sourceAddress,
                        style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
                latest?.let{Text(date(it.atMs)+" · "+(if(it.dm.kind==TruckDmKind.ACTIVE)"DM1" else "DM2"),style=MaterialTheme.typography.labelSmall)}
                HorizontalDivider()
            }
        }
    }
}

@Composable
private fun MiniBeforeAfterPanel(snapshots:List<MiniDmSnapshot>,maker:String?){
    val eligible=remember(snapshots){snapshots.filter{it.comparable()}.sortedByDescending{it.atMs}}
    var expanded by remember{mutableStateOf(false)}
    var beforeId by remember{mutableStateOf<String?>(null)}
    var afterId by remember{mutableStateOf<String?>(null)}
    var beforeOpen by remember{mutableStateOf(false)}
    var afterOpen by remember{mutableStateOf(false)}
    val before=eligible.firstOrNull{it.scanId==beforeId}
    val later=eligible.filter{before!=null&&MiniDmObservationHistory.canCompare(before,it)}
    val after=later.firstOrNull{it.scanId==afterId}
    val comparison=if(before!=null&&after!=null)MiniDmObservationHistory.compare(before,after) else null
    fun label(s:MiniDmSnapshot)=date(s.atMs)+" · "+MiniOemBlockLabels.display(maker,s.system)+" · SA "+s.dm.sourceAddress+
        (if(s.dm.kind==TruckDmKind.ACTIVE)" · DM1" else " · DM2")
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("До и после ремонта",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text("Сравнение сохранённых полных DM-ответов одного источника. Не подтверждает физическую исправность.",style=MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){Text(if(expanded)"Свернуть сравнение" else "Сравнить наблюдения")}
            if(expanded){
                val choices=eligible.filter{b->eligible.any{MiniDmObservationHistory.canCompare(b,it)}}
                if(choices.isEmpty())Text("Нужны два полных сохранённых ответа одной машины, блока, SA и вида DM. Неизвестный старый формат не сравнивается.")
                else{
                    Box{
                        OutlinedButton(onClick={beforeOpen=true},modifier=Modifier.fillMaxWidth()){Text(before?.let(::label)?:"Выбрать запись ДО")}
                        DropdownMenu(expanded=beforeOpen,onDismissRequest={beforeOpen=false},modifier=Modifier.heightIn(max=320.dp)){
                            choices.forEach{item->DropdownMenuItem(text={Text(label(item))},onClick={beforeId=item.scanId;afterId=null;beforeOpen=false})}
                        }
                    }
                    Box{
                        OutlinedButton(onClick={afterOpen=true},enabled=later.isNotEmpty(),modifier=Modifier.fillMaxWidth()){Text(after?.let(::label)?:"Выбрать запись ПОСЛЕ")}
                        DropdownMenu(expanded=afterOpen,onDismissRequest={afterOpen=false},modifier=Modifier.heightIn(max=320.dp)){
                            later.forEach{item->DropdownMenuItem(text={Text(label(item))},onClick={afterId=item.scanId;afterOpen=false})}
                        }
                    }
                    comparison?.let{c->
                        listOf("Новые в ответе" to c.added,"По-прежнему в ответе" to c.remained,"Не обнаружены в ответе ПОСЛЕ" to c.notSeenAfter).forEach{(title,codes)->
                            Text(title+" · "+codes.size,fontWeight=FontWeight.SemiBold)
                            if(codes.isEmpty())Text("Нет")
                            else codes.forEach{code->Text("SPN "+code.spn+" / FMI "+code.fmi)}
                        }
                        Text("Отсутствие кода в этом полном ответе не заменяет контрольную диагностику. Отсутствие ответа не сравнивается.",style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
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
                MiniTruckPicker.candidates.forEach{item->DropdownMenuItem(text={Text(item.maker)},onClick={maker=item.maker;open=false})}
            }
            Button(onClick={},enabled=false,modifier=Modifier.fillMaxWidth()){Text("Загрузить вспомогательную базу")}
            Text("Загрузка станет доступна после подключения подписанных пакетов и серверного API. Сейчас скачивание не имитируется.",style=MaterialTheme.typography.bodySmall)
        }
    }
}
