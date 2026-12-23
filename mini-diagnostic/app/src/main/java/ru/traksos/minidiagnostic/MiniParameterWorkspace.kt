package ru.traksos.minidiagnostic

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale
import java.util.UUID
import kotlin.math.*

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
    fun save(r:MiniParameterRecording,id:String=UUID.randomUUID().toString(),partial:Boolean=false):File = synchronized(writeLock){
        check(r.samples.isNotEmpty()){"EMPTY_RECORD"}
        require(UUID.fromString(id).toString()==id)
        require(!partial || r.stoppedEarly)
        check(dir.isDirectory || dir.mkdirs()){"DIRECTORY"}
        val base="params-"+r.origin.name+"-"+r.samples.first().utcMs+"-"+id
        val complete=File(dir,base+".csv")
        val pending=File(dir,base+".partial.csv")
        if(complete.isFile)return@synchronized complete
        check(pending.isFile || files().size<MINI_PARAMETER_HISTORY_CAPACITY){"HISTORY_FULL"}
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

private val plotColors=listOf(Color(0xFFFF9B3F),Color(0xFF59C7F5),Color(0xFF74DDA6),
    Color(0xFFC69BFF),Color(0xFFFF7777),Color(0xFFE2D166))
private fun valueText(v:Double?)=v?.let{String.format(Locale.ROOT,"%.2f",it)}?:"—"

@Composable
private fun MiniParameterPlot(graph:MiniParameterGraph,samples:List<MiniParameterSample>){
    val numbers=remember(graph,samples){samples.flatMap{r->graph.channels.mapNotNull{MiniParameterContinuity.plotValue(r,it.id)}}}
    val lower=numbers.minOrNull()?:0.0
    val upper=numbers.maxOrNull()?:1.0
    val padding=max((upper-lower)*0.12,max(abs(upper)*0.005,0.01))
    val lo=lower-padding;val hi=upper+padding
    val from=samples.firstOrNull()?.elapsedMs?:0L
    val to=max(from+1000L,samples.lastOrNull()?.elapsedMs?:1000L)
    val grid=MaterialTheme.colorScheme.outlineVariant
    val lossColor=MaterialTheme.colorScheme.error
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(graph.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text("Единица: "+graph.channels.first().unit,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(samples.isNotEmpty())Text("Отсчётов: "+samples.size,style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(numbers.isEmpty()){
                Box(Modifier.fillMaxWidth().height(104.dp),contentAlignment=Alignment.Center){
                    Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text("Нет показаний",fontWeight=FontWeight.SemiBold,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("Нет доступных отсчётов",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            } else {
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Column(Modifier.height(136.dp),verticalArrangement=Arrangement.SpaceBetween){
                        Text(valueText(hi),style=MaterialTheme.typography.labelSmall)
                        Text(valueText((lo+hi)/2),style=MaterialTheme.typography.labelSmall)
                        Text(valueText(lo),style=MaterialTheme.typography.labelSmall)
                    }
                    Canvas(Modifier.weight(1f).height(136.dp)){
                        for(i in 0..4){
                            val y=size.height*i/4
                            val x=size.width*i/4
                            drawLine(grid,Offset(0f,y),Offset(size.width,y),1.dp.toPx())
                            drawLine(grid,Offset(x,0f),Offset(x,size.height),1.dp.toPx())
                        }
                        fun pt(t:Long,v:Double)=Offset(((t-from).toDouble()/(to-from)*size.width).toFloat(),
                            ((hi-v)/(hi-lo)*size.height).toFloat())
                        graph.channels.forEachIndexed{index,c->
                            val color=plotColors[index%plotColors.size]
                            var prev:MiniParameterSample?=null
                            samples.forEach{row->
                                val v=MiniParameterContinuity.plotValue(row,c.id)
                                val old=prev
                                val before=old?.let{MiniParameterContinuity.plotValue(it,c.id)}
                                if(v!=null){
                                    val p=pt(row.elapsedMs,v)
                                    if(old!=null && before!=null && MiniParameterContinuity.connects(old,row,c.id)){
                                        drawLine(color,pt(old.elapsedMs,before),p,2.dp.toPx())
                                    }
                                    drawCircle(color,2.dp.toPx(),p)
                                }
                                prev=row
                            }
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                    Text("+"+(from/1000)+" с",style=MaterialTheme.typography.labelSmall)
                    Text("Время",style=MaterialTheme.typography.labelSmall)
                    Text("+"+(to/1000)+" с",style=MaterialTheme.typography.labelSmall)
                }
            }
            if(samples.any{row->graph.channels.any{MiniParameterContinuity.plotValue(row,it.id)==null}})Surface(color=MaterialTheme.colorScheme.errorContainer,shape=MaterialTheme.shapes.small,modifier=Modifier.fillMaxWidth()){
                Text("Разрывы графика означают отсутствие актуальных данных, не нулевое значение. Если канал недоступен, вместо значения показано «—».",
                    modifier=Modifier.padding(10.dp),color=MaterialTheme.colorScheme.onErrorContainer,style=MaterialTheme.typography.bodySmall)
            }
            graph.channels.forEachIndexed{i,c->
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Canvas(Modifier.size(12.dp)){drawCircle(plotColors[i%plotColors.size])}
                    Text(c.title,modifier=Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium)
                    val latest=samples.lastOrNull()
                    if(latest!=null && latest.quality!=MiniSampleQuality.AVAILABLE)
                        Text("— "+c.unit,color=lossColor,fontWeight=FontWeight.SemiBold)
                    else Text(valueText(latest?.values?.get(c.id))+" "+c.unit,fontWeight=FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
internal fun MiniParameterWorkspace(system:TruckSystem,onDemoChange:(Boolean)->Unit={},onStreamQualityChange:(MiniSampleQuality?)->Unit={},onRecordingChange:(Boolean)->Unit){
    val context=LocalContext.current
    val store=remember(context){MiniParameterStore(File(context.noBackupFilesDir,"parameter-recordings-v1"))}
    val checkpointScope=rememberCoroutineScope()
    val groups=remember(system){MiniParameterCatalog.groups(system)}
    val graphs=remember(system){groups.flatMap{it.graphs}}
    val allChannels=remember(system){graphs.flatMap{it.channels}}
    val prefs=remember(context){context.getSharedPreferences("mini_parameter_ui_v1",0)}
    var selected by remember(system){mutableStateOf(MiniWorkspacePreferences.selection(system,prefs.getString(system.name+"_graphs",null)))}
    var expanded by rememberSaveable(system){mutableStateOf(groups.firstOrNull()?.title)}
    var showPicker by rememberSaveable(system){mutableStateOf(false)}
    var showDemoTools by rememberSaveable(system){mutableStateOf(false)}
    var showEmptyPlots by rememberSaveable(system){mutableStateOf(false)}
    var demo by remember(system){mutableStateOf(false)}
    var demoLostAt by remember(system){mutableStateOf<Long?>(null)}
    var demoStallAt by remember(system){mutableStateOf<Long?>(null)}
    var packetAge by remember(system){mutableStateOf<Long?>(null)}
    var missingChannels by remember(system){mutableIntStateOf(0)}
    var demoPhase by remember(system){mutableStateOf(MiniReadPhase.IDLE)}
    var demoRetry by remember(system){mutableIntStateOf(0)}
    var demoManualRetry by remember(system){mutableStateOf(false)}
    var demoQuality by remember(system){mutableStateOf(MiniSampleQuality.AVAILABLE)}
    var preview by remember(system){mutableStateOf(emptyList<MiniParameterSample>())}
    var preparingCapture by remember(system){mutableStateOf(false)}
    var recording by remember(system){mutableStateOf<MiniParameterRecorder?>(null)}
    var captureId by remember(system){mutableStateOf<String?>(null)}
    var checkpointWarning by remember(system){mutableStateOf(false)}
    var captureRows by remember(system){mutableStateOf(emptyList<MiniParameterSample>())}
    var recordStart by remember{mutableLongStateOf(0L)}
    var duration by remember(system){mutableIntStateOf(MiniWorkspacePreferences.duration(prefs.getInt(system.name+"_seconds",30)))}
    var elapsed by remember{mutableIntStateOf(0)}
    var finished by remember(system){mutableStateOf<MiniParameterRecording?>(null)}
    var saved by remember(system){mutableStateOf<File?>(null)}
    var message by remember{mutableStateOf("")}
    var showCapture by remember{mutableStateOf(false)}

    LaunchedEffect(system,selected,duration){
        prefs.edit().putString(system.name+"_graphs",selected.joinToString(","))
            .putInt(system.name+"_seconds",duration).apply()
    }

    fun persist(r:MiniParameterRecording){
        val id=captureId ?: return
        saved=runCatching{store.save(r,id)}.getOrNull()
        message=if(saved!=null) "Запись сохранена в истории." else "Не удалось сохранить: проверьте место и лимит $MINI_PARAMETER_HISTORY_CAPACITY записей. Данные доступны до выхода из экрана."
    }
    fun stop(){
        val active=recording?:return
        val report=active.finish((SystemClock.elapsedRealtime()-recordStart).coerceAtLeast(0))
        recording=null
        onRecordingChange(false)
        finished=report
        captureRows=report.samples
        showCapture=true
        elapsed=min(duration,((SystemClock.elapsedRealtime()-recordStart).coerceAtLeast(0)/1000).toInt())
        if(report.samples.isNotEmpty())persist(report) else message="Нет отсчётов для сохранения."
    }
    BackHandler(enabled=recording!=null){stop()}
    DisposableEffect(context){
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver{_,event->
            if(event==Lifecycle.Event.ON_STOP){
                stop()
                demo=false
                demoLostAt=null
                demoStallAt=null
                demoQuality=MiniSampleQuality.AVAILABLE
            }
        }
        lifecycle?.addObserver(observer)
        onDispose{
            lifecycle?.removeObserver(observer)
            stop()
        }
    }
    LaunchedEffect(demo){onDemoChange(demo)}
    LaunchedEffect(demo,demoQuality){onStreamQualityChange(if(demo)demoQuality else null)}
    DisposableEffect(Unit){onDispose{onDemoChange(false);onStreamQualityChange(null)}}
    LaunchedEffect(demo,system){
        if(!demo || allChannels.isEmpty())return@LaunchedEffect
        val start=SystemClock.elapsedRealtime()
        val supervisor=MiniReadSessionSupervisor(MiniParameterOrigin.DEMO,allChannels)
        var token=0L
        // Explicit demo binding. These acknowledgements are simulated only;
        // never reuse them as proof of teardown on the physical adapter.
        fun execute(effect:MiniReadEffect?,at:Long){
            when(effect){
                is MiniReadEffect.Open -> {token=effect.token;supervisor.opened(token,at)}
                is MiniReadEffect.Close -> supervisor.closed(effect.token,at,true)
                null -> Unit
            }
        }
        execute(supervisor.start(start),start)
        preview=emptyList()
        demoLostAt=null
        demoStallAt=null
        demoManualRetry=false
        demoQuality=MiniSampleQuality.AVAILABLE
        while(true){
            val now=SystemClock.elapsedRealtime()
            val relative=now-start
            val wall=System.currentTimeMillis()
            val disconnected=demoLostAt?.let{now-it<5000}==true
            if(!disconnected)demoLostAt=null
            val stalled=demoStallAt?.let{now-it<5000}==true
            if(!stalled)demoStallAt=null
            val health=if(disconnected)MiniBluetoothHealth.OFF else MiniBluetoothHealth.READY
            if(demoManualRetry && health==MiniBluetoothHealth.READY){
                demoManualRetry=false
                execute(supervisor.start(now),now)
            }
            // The watchdog must run before accepting new data: a late reply
            // cannot silently revive a timed-out generation.
            execute(supervisor.tick(now,health,true),now)
            if(!disconnected && !stalled)
                supervisor.receive(token,MiniParameterOrigin.DEMO,now,MiniParameterDemo.values(allChannels,relative))
            val reading=supervisor.sample(now)
            demoPhase=supervisor.phase
            demoRetry=supervisor.attempt
            val quality=reading.quality
            demoQuality=quality
            packetAge=reading.lastPacketAgeMs
            missingChannels=reading.missingChannels
            val values=reading.values
            preview=(preview+MiniParameterSample(relative,wall,values,quality)).takeLast(60)
            recording?.let{r->
                val t=now-recordStart
                elapsed=min(r.durationSeconds,(t/1000).toInt())
                if(t>=r.durationSeconds*1000L)stop()
                else if(r.accept(t,wall,values,quality)){
                    captureRows=r.snapshot()
                    val id=captureId
                    val partial=r.checkpoint()
                    if(id!=null){
                        val ok=withContext(Dispatchers.IO){runCatching{store.save(partial,id,partial=true)}.isSuccess}
                        if(captureId==id && recording===r)checkpointWarning=!ok
                    }
                }
            }
            delay(1000L)
        }
    }

    var canImportOpen by remember{mutableStateOf(false)}
    if(canImportOpen)MiniJ1939ParameterDialog{canImportOpen=false}
    Text("Параметры ЭБУ",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    if(system==TruckSystem.ENGINE){
        OutlinedButton(onClick={canImportOpen=true},enabled=recording==null && !preparingCapture,modifier=Modifier.fillMaxWidth()){Text("Разобрать параметры из CAN-записи")}
    }
    MiniEmptyState("Нет связи с ЭБУ","Живые данные недоступны: профиль обмена CDP+ ещё не подтверждён. Демо и импорт не являются живым опросом.")
    if(graphs.isEmpty()){
        Text("Для этой системы каталог параметров ещё не подготовлен. Неизвестные значения не подставляются.")
        return
    }
    Text("Каталог возможных параметров, а не список поддерживаемых датчиков. Наличие, единицы и количество цилиндров проверяются для конкретного блока.",style=MaterialTheme.typography.bodySmall)
    OutlinedCard(Modifier.fillMaxWidth()){
        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            MiniTileScene("DATA",Modifier.size(56.dp))
            Column(Modifier.weight(1f)){
                Text("Демо графиков",fontWeight=FontWeight.Bold)
                Text("Искусственные значения, не с автомобиля",style=MaterialTheme.typography.bodySmall)
            }
            Switch(checked=demo,onCheckedChange={v->
                demo=v
                if(finished==null || saved!=null || finished?.samples?.isEmpty()==true)showCapture=false
                if(!v){preview=emptyList();demoLostAt=null;demoStallAt=null;packetAge=null;demoQuality=MiniSampleQuality.AVAILABLE}
            },enabled=recording==null && !preparingCapture)
        }
    }
    if(demo){
        Text(when(demoQuality){
            MiniSampleQuality.AVAILABLE -> "ДЕМО: поток данных"
            MiniSampleQuality.LINK_LOST -> "ДЕМО: обрыв · экран и запись сохранены"
            MiniSampleQuality.RECONNECTING -> "ДЕМО: восстановление потока…"
            MiniSampleQuality.DATA_STALE -> "ДЕМО: ответы перестали поступать · данные устарели"
        },color=if(demoQuality==MiniSampleQuality.AVAILABLE)MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error)
        Text("Сеанс DEMO: "+when(demoPhase){
            MiniReadPhase.IDLE -> "остановлен"
            MiniReadPhase.OPENING -> "открытие"
            MiniReadPhase.WAITING_DATA -> "ожидание данных"
            MiniReadPhase.STREAMING -> "чтение"
            MiniReadPhase.CLOSING -> "закрытие"
            MiniReadPhase.BACKOFF -> "ожидание повтора"
            MiniReadPhase.EXHAUSTED -> "лимит повторов"
            MiniReadPhase.BLOCKED -> "закрытие не подтверждено"
        }+" · повторов "+demoRetry+"/3",style=MaterialTheme.typography.bodySmall)
        if(demoPhase==MiniReadPhase.EXHAUSTED)OutlinedButton(onClick={demoManualRetry=true},enabled=!demoManualRetry,modifier=Modifier.fillMaxWidth()){Text("ДЕМО: повторить соединение")}
        Text("Последний пакет: "+(packetAge?.let{String.format(Locale.ROOT,"%.1f с назад",it/1000.0)}?:"нет")+" · без нового отсчёта: "+missingChannels+"/"+allChannels.size,style=MaterialTheme.typography.bodySmall)
        TextButton(onClick={showDemoTools=!showDemoTools},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
            Text(if(showDemoTools)"Скрыть тесты демо" else "Дополнительные тесты демо")
        }
        if(showDemoTools){
            OutlinedButton(onClick={demoLostAt=SystemClock.elapsedRealtime();demoQuality=MiniSampleQuality.LINK_LOST},enabled=demoLostAt==null && demoStallAt==null,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("ДЕМО: проверить обрыв на 5 с")}
            OutlinedButton(onClick={demoStallAt=SystemClock.elapsedRealtime()},enabled=demoLostAt==null && demoStallAt==null,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("ДЕМО: проверить зависание данных на 5 с")}
        }
    }
    OutlinedButton(onClick={showPicker=!showPicker},enabled=recording==null && !preparingCapture,modifier=Modifier.fillMaxWidth()){
        Text((if(showPicker)"Скрыть выбор" else "Выбрать графики")+" · "+selected.size+" / 6")
    }
    if(showPicker){
        groups.forEach{group->
            OutlinedCard(Modifier.fillMaxWidth()){
                Column(Modifier.padding(8.dp)){
                    TextButton(onClick={expanded=if(expanded==group.title)null else group.title},modifier=Modifier.fillMaxWidth()){
                        Text(group.title+"  "+if(expanded==group.title)"−" else "+")
                    }
                    if(expanded==group.title)group.graphs.forEach{graph->
                        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                            Checkbox(checked=graph.id in selected,onCheckedChange={checked->
                                selected=if(checked)selected+graph.id else selected-graph.id
                                if(finished==null || saved!=null || finished?.samples?.isEmpty()==true)showCapture=false
                            },enabled=recording==null && !preparingCapture && (graph.id in selected || selected.size<6))
                            Column(Modifier.weight(1f)){
                                Text(graph.title)
                                Text(graph.channels.joinToString(" · "){it.title},style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }
    if(demo || recording!=null || finished!=null || saved!=null || message.isNotEmpty()){
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Запись показаний",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Text("ДЕМО · один отсчёт в секунду · до 60 с",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(recording==null){
                Text("Длительность: "+duration+" с")
                Slider(value=duration.toFloat(),onValueChange={duration=it.roundToInt()},valueRange=1f..60f,steps=58,enabled=!preparingCapture)
                Button(onClick={
                    if(preparingCapture || recording!=null)return@Button
                    val channels=graphs.filter{it.id in selected}.flatMap{it.channels}
                    val r=MiniParameterRecorder(MiniParameterOrigin.DEMO,system,channels,duration)
                    r.accept(0L,System.currentTimeMillis(),preview.lastOrNull()?.values.orEmpty(),demoQuality)
                    val id=UUID.randomUUID().toString()
                    preparingCapture=true;message=""
                    val partial=r.checkpoint()
                    checkpointScope.launch{
                        try{
                            when(withContext(Dispatchers.IO){store.reserveInitial(partial,id)}){
                                MiniParameterStartResult.HISTORY_FULL ->
                                    message="Запись не начата: история заполнена. Освободите одно место в истории параметров."
                                MiniParameterStartResult.STORE_UNAVAILABLE ->
                                    message="Запись не начата: не удалось сохранить первый отсчёт. Проверьте свободное место и повторите."
                                MiniParameterStartResult.RESERVED -> {
                                    if(demo){
                                        recordStart=SystemClock.elapsedRealtime()
                                        captureId=id;checkpointWarning=false
                                        recording=r;captureRows=r.snapshot();finished=null;saved=null;showCapture=true
                                        elapsed=0;showPicker=false;onRecordingChange(true)
                                    }else{
                                        message="Демо остановлено. Первый отсчёт сохранён как незавершённая запись."
                                    }
                                }
                            }
                        }finally{preparingCapture=false}
                    }
                },enabled=!preparingCapture && demo && preview.isNotEmpty() && selected.isNotEmpty() && (finished==null || saved!=null || finished?.samples?.isEmpty()==true),modifier=Modifier.fillMaxWidth()){
                    Text(if(preparingCapture)"Сохраняем первый отсчёт…" else "Записать демо · "+duration+" с")
                }
                if(!demo)Text("Включите демо для проверки графиков и записи.",style=MaterialTheme.typography.bodySmall)
            } else {
                LinearProgressIndicator(progress={elapsed.toFloat()/duration},modifier=Modifier.fillMaxWidth())
                Text("Запись DEMO: "+elapsed+" / "+duration+" с · отсчётов: "+captureRows.size)
                Button(onClick={stop()},modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Остановить и сохранить")}
            }
            if(checkpointWarning && recording!=null)Text("Не удалось записать промежуточную копию. Данные пока в памяти.",color=MaterialTheme.colorScheme.error)
            if(message.isNotEmpty())Text(message)
            if(finished!=null && saved==null && finished?.samples?.isNotEmpty()==true){
                OutlinedButton(onClick={finished?.let{persist(it)}},modifier=Modifier.fillMaxWidth()){Text("Повторить сохранение")}
            }
            saved?.let{MiniParameterFileActions(it)}
            if(finished!=null && recording==null)TextButton(onClick={showCapture=!showCapture}){
                Text(if(showCapture)"Вернуться к текущим графикам" else "Показать записанные графики")
            }
        }
    }
    }
    val shown=if(showCapture)captureRows else if(demo)preview else emptyList()
    val shownGraphs=if(showCapture && finished!=null){
        val ids=finished!!.channels.map{it.id}.toSet()
        graphs.filter{g->g.channels.all{it.id in ids}}
    }else graphs.filter{it.id in selected}
    if(shownGraphs.isEmpty())Text("Выберите хотя бы один график.")
    else{
        Text(if(showCapture)"Запись · DEMO" else if(demo)"Текущие графики · DEMO" else "Графики · нет связи с ЭБУ",fontWeight=FontWeight.Bold)
        if(!demo&&!showCapture&&shown.isEmpty()){
            TextButton(onClick={showEmptyPlots=!showEmptyPlots},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text(if(showEmptyPlots)"Скрыть пустые графики" else "Показать выбранные графики ("+shownGraphs.size+")")
            }
        }
        if(demo||showCapture||shown.isNotEmpty()||showEmptyPlots)
            shownGraphs.forEach{graph->MiniParameterPlot(graph,shown)}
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
    var filter by rememberSaveable{mutableStateOf(MiniParameterHistoryFilter.ALL)}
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
        val result=withContext(Dispatchers.IO){runCatching{store.files()}}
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
            if(loaded&&!loadError&&files.isEmpty())MiniEmptyState("Записей пока нет","Сохранённые графики и CSV появятся здесь после записи параметров.")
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
                    val label=if(file.name.startsWith("params-DEMO-"))"DEMO" else "ЭБУ"
                    OutlinedCard(onClick={openedName=if(opened==file)null else file.name},modifier=Modifier.fillMaxWidth()){
                        Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            MiniTileScene("DATA",Modifier.size(52.dp))
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text((if(label=="DEMO")"Демонстрационная запись" else "Запись ЭБУ")+(if(file.name.endsWith(".partial.csv"))" · прервана, восстановлена" else ""),fontWeight=FontWeight.Bold)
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
