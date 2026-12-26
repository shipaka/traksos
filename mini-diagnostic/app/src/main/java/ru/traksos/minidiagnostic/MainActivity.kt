package ru.traksos.minidiagnostic

import android.os.Bundle
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.core.*
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.ui.draw.scale
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private val Orange = Color(0xFFFF8B23)
private val Graphite = Color(0xFF11171E)
private val Panel = Color(0xFF202830)
private val Line = Color(0xFF3E4955)
private val Muted = Color(0xFFB2BCC7)
private val Red = Color(0xFFFF6262)
private val Green = Color(0xFF68D5A0)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window,false)
        if(android.os.Build.VERSION.SDK_INT>=29) window.isNavigationBarContrastEnforced=false
        window.statusBarColor = 0xFF11171E.toInt()
        window.navigationBarColor = 0xFF11171E.toInt()
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        MiniResearchSync.schedule(applicationContext)
        MiniPrivateHistory.schedule(applicationContext)
        MiniPilotUpdate.schedule(applicationContext)
        MiniRepairAutoUpdate.schedule(applicationContext)
        setContent {
            LaunchedEffect(Unit){withContext(Dispatchers.IO){MiniRepairLocal.refresh(applicationContext)}}
            MaterialTheme(
                colorScheme = darkColorScheme(primary = Orange, onPrimary = Color(0xFF241305),
                    primaryContainer = Color(0xFF442B17), onPrimaryContainer = Color(0xFFFFC58D),
                    background = Graphite, surface = Panel, surfaceVariant = Color(0xFF29333D),
                    onSurface = Color(0xFFF2F5F8), onBackground = Color(0xFFF2F5F8),
                    onSurfaceVariant = Muted, outline = Color(0xFF77828E), outlineVariant = Line, error = Red),
                shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(14.dp),
                    large = RoundedCornerShape(18.dp), extraLarge = RoundedCornerShape(24.dp))
            ) {
                Surface(color = Graphite, modifier = Modifier.fillMaxSize()) {
                    // Show the approved startup artwork on cold launch only, not after
                    // a Bluetooth failure, tab change, or Activity recreation.
                    var startupReady by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(savedInstanceState!=null) }
                    LaunchedEffect(Unit){
                        if(!startupReady){ delay(1250L); startupReady=true }
                    }
                    key(startupReady){
                        Box(Modifier.fillMaxSize().miniScreenEnter()){
                            if(startupReady) MiniFounderGate {
                                MiniScanPreview(intent) { AutocomHome { MiniApp() } }
                            } else Splash()
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Brand(subtitle: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        MiniLogo(Modifier.weight(1f).height(38.dp))
        Column(Modifier.weight(1f)) {
            Text("Mini Diagnostic", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(subtitle, color = Muted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun MiniApp() {
    val context = androidx.compose.ui.platform.LocalContext.current
    var ready by remember { mutableStateOf(false) }
    val session = remember { DemoSession(startedAt = SystemClock.elapsedRealtime()) }
    var state by remember { mutableStateOf(session.connect(0)) }
    var tab by remember { mutableIntStateOf(1) }
    var elapsed by remember { mutableLongStateOf(0L) }
    var message by remember { mutableStateOf("") }
    val prefs = remember { context.getSharedPreferences("mini_demo_history", 0) }
    var history by remember { mutableStateOf(emptyList<DemoReport>()) }
    var legacyHistory by remember { mutableStateOf(emptyList<String>()) }
    var openedReport by remember { mutableStateOf<DemoReport?>(null) }
    var openedLegacy by remember { mutableStateOf<String?>(null) }
    var scan by remember { mutableStateOf(MiniTrailerScan.idle<DemoReport>()) }
    var historyOpen by remember { mutableStateOf(false) }
    var historyPage by remember { mutableIntStateOf(0) }
    var bleProbeOpen by remember { mutableStateOf(false) }
    var connectionGuideOpen by remember { mutableStateOf(false) }
    var modulePickerOpen by remember { mutableStateOf(false) }
    var manualTargetId by remember { mutableStateOf<String?>(null) }
    var electricalCase by remember { mutableStateOf(DemoElectricalCase.NO_MEASUREMENT) }
    val electrical=DemoElectricalPreview.snapshot(state.connected,electricalCase)
    var electricalExpanded by remember { mutableStateOf(false) }

    fun now() = SystemClock.elapsedRealtime() - session.startedAt
    fun apply(desired: LightState) {
        val reply = session.setLights(desired.enabled, now())
        state = reply.state
        message = if (reply.code == ResultCode.OK) "" else "Команда отклонена: ${reply.code}"
    }
    fun off() { state = session.allOff(now()).state }
    fun startScan() {
        if (scan.running || !electrical.canRunDemo) return
        off()
        historyOpen = false
        scan = scan.start()
    }
    LaunchedEffect(Unit) {
        // Read local report index asynchronously. No artificial delay or network connection.
        val saved = withContext(Dispatchers.IO) {
            DemoReportCodec.decode(prefs.getString("reports_v2", "").orEmpty()) to
                prefs.getString("reports", "").orEmpty().split("\n").filter { it.isNotBlank() }.take(50)
        }
        history=saved.first; legacyHistory=saved.second
        ready = true
        var last = 0L
        while (true) {
            elapsed = now()
            if (state.connected && elapsed - last >= 500) {
                state = session.heartbeat(elapsed).state
                last = elapsed
            } else state = session.advance(elapsed)
            // Lighting is a legacy demo path; the brake workspace needs only
            // the simulator heartbeat, not a 25 Hz screen refresh.
            delay(if(tab==0)40L else 250L)
        }
    }
    LaunchedEffect(scan.generation,scan.running,state.connected,electricalCase) {
        if (!scan.running) return@LaunchedEffect
        if (!electrical.canRunDemo) {
            scan = scan.cancel()
            return@LaunchedEffect
        }
        // Explicitly demo-only scan. Never submits CAN requests.
        val token = scan.generation
        for (i in 1..20) {
            delay(90)
            if (!scan.accepts(token)) return@LaunchedEffect
            scan = scan.advance(token, i * 5)
        }
        if (!scan.accepts(token)) return@LaunchedEffect
        val report=DemoReports.make(java.util.UUID.randomUUID().toString(),System.currentTimeMillis(),manualTargetId,electrical)
        history=(listOf(report)+history).take(50)
        historyPage=0
        prefs.edit().putString("reports_v2",DemoReportCodec.encode(history)).apply()
        scan = scan.finish(token,report)
    }
    if (!ready) {
        Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
            Column(Modifier.fillMaxWidth().padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Text("Загрузка демо-истории",style=MaterialTheme.typography.titleMedium)
                MiniLoadingLine()
            }
        }
        return
    }
    openedReport?.let { report ->
        MiniReferenceScreen("Отчёт прицепа · ДЕМО",{openedReport=null}){
            ReportContent(report)
        }
    }
    openedLegacy?.let { old ->
        MiniReferenceScreen("Старая запись · ДЕМО",{openedLegacy=null}){
            Text(old)
            Text("В прежней версии сохранялись только дата и количество ошибок. Коды и расшифровки восстановить невозможно.",
                style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (bleProbeOpen) BenchBleDialog { bleProbeOpen = false }
    if (connectionGuideOpen) DiagnosticGuideDialog(manualTargetId) { connectionGuideOpen = false }
    if (modulePickerOpen) ModulePickerDialog(manualTargetId,
        onSelect={
            if (manualTargetId != it) {
                manualTargetId=it
                scan=scan.reset()
            }
            modulePickerOpen=false
        },
        onClose={ modulePickerOpen=false })
    // The host AutocomHome already applies the system safe drawing insets.
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Brand(if (tab == 0) "Проверка освещения" else "Диагностика прицепа")
            Row(Modifier.fillMaxWidth().border(1.dp, if(state.connected) Green else Line, RoundedCornerShape(10.dp))
                .clickable { off(); scan = scan.cancel(); bleProbeOpen = true }
                .heightIn(min=48.dp).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (state.connected) "● Виртуальный адаптер" else "○ Демо отключено",
                    color = if(state.connected) Green else Muted, modifier = Modifier.weight(1f), fontSize = 13.sp)
                Text("ДЕМО", color = Orange, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            }
            if (tab == 0) {
                val lights = state.lights
                val outputs = lights.displayedOutputs(elapsed)
                TrailerLighting(outputs)
                if (lights.faults.isNotEmpty()) {
                    Text("Защита: " + lights.faults.joinToString { it.title }, color = Red)
                    OutlinedButton(onClick = {
                        lights.faults.forEach { state = session.resetFault(it,now()).state }
                    }, enabled = state.connected) { Text("Сброс после ремонта") }
                }
                Group("Поворотники") {
                    val turn = lights.enabled.intersect(setOf(Channel.LEFT,Channel.RIGHT))
                    listOf(Triple("←","Левый",Turn.LEFT),Triple("↔","Аварийка",Turn.BOTH),Triple("→","Правый",Turn.RIGHT)).forEach { (icon,label,mode) ->
                        val target = when(mode) { Turn.LEFT -> setOf(Channel.LEFT); Turn.RIGHT -> setOf(Channel.RIGHT); else -> setOf(Channel.LEFT,Channel.RIGHT) }
                        val active = turn == target
                        Tile(icon,label,active,state.connected,Modifier.weight(1f),
                            glow = active && (Channel.LEFT in outputs || Channel.RIGHT in outputs)) {
                            apply(lights.turn(if (active) Turn.OFF else mode))
                        }
                    }
                }
                Group("Габариты") {
                    Tile("◉","Левый борт",Channel.LEFT_SIDE in lights.enabled,state.connected,Modifier.weight(1f)) { apply(lights.toggle(Channel.LEFT_SIDE)) }
                    Tile("◉ ◉","Оба борта",lights.enabled.containsAll(setOf(Channel.LEFT_SIDE,Channel.RIGHT_SIDE)),state.connected,Modifier.weight(1f)) { apply(lights.bothSides()) }
                    Tile("◉","Правый борт",Channel.RIGHT_SIDE in lights.enabled,state.connected,Modifier.weight(1f)) { apply(lights.toggle(Channel.RIGHT_SIDE)) }
                }
                Group("Остальное освещение") {
                    listOf(Triple("⊙","Стоп",Channel.STOP),Triple("⇦","Задний ход",Channel.REVERSE),Triple("≋","Противотуманка",Channel.FOG)).forEach { (icon,label,ch) ->
                        Tile(icon,label,ch in lights.enabled,state.connected,Modifier.weight(1f)) { apply(lights.toggle(ch)) }
                    }
                }
                Text("Демонстрационная схема. Подсветка номера зависит от проводки прицепа.", color = Muted, fontSize = 11.sp)
                Button(onClick = { off() }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFC72D2D),contentColor = Color.White)) {
                    Text("⏻  Выключить всё", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                }
                if (message.isNotEmpty()) Text(message,color = Red)
                Row(Modifier.fillMaxWidth(),horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = { state = if(state.connected) session.disconnect() else session.connect(now()) },
                        modifier = Modifier.weight(1f)) { Text(if(state.connected) "Разорвать демо" else "Подключить демо",fontSize = 11.sp) }
                    OutlinedButton(onClick = { state = session.trip(Channel.LEFT_SIDE) }, enabled = state.connected,
                        modifier = Modifier.weight(1f)) { Text("Демо: КЗ",fontSize = 11.sp) }
                }
            } else {
                ElectricalStatusPanel(electrical,electricalCase,electricalExpanded,
                    onExpand={ electricalExpanded=!electricalExpanded },
                    onScenario={ next ->
                        if (next != electricalCase) {
                            scan=scan.reset()
                            electricalCase=next
                        }
                    })
                Card(modifier = Modifier.fillMaxWidth(),colors = CardDefaults.cardColors(containerColor = Panel)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(horizontalArrangement=Arrangement.spacedBy(12.dp),verticalAlignment=Alignment.CenterVertically){
                            MiniTileScene("TRAILER",Modifier.size(56.dp))
                            Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text("ABS / EBS",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                                Text(when{
                                    scan.running -> "ДЕМО · поиск блока"
                                    scan.report!=null -> "ДЕМО · отчёт готов"
                                    !electrical.canRunDemo -> "ДЕМО · нет связи"
                                    else -> "Демонстрационная диагностика"
                                },style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
                            }
                        }
                        val chosen = manualTargetId?.let(CoverageRoadmap::byId)
                        Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                Text("Режим поиска",style=MaterialTheme.typography.labelMedium,color=Muted)
                                Text(if(chosen!=null) chosen.maker+" · "+chosen.model else "Автоматический поиск",
                                    style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                                Text(if(chosen!=null) "Блок выбран вручную" else "Симулятор подберёт пример блока",
                                    style=MaterialTheme.typography.bodySmall,color=Muted)
                            }
                        }
                        if(scan.running) {
                            Text(when { scan.progress < 25 -> "Подключение симулятора"; scan.progress < 60 -> "Идентификация (демо)"; else -> "Чтение примеров ошибок" },
                                style=MaterialTheme.typography.bodyMedium)
                            val progress by animateFloatAsState(scan.progress / 100f,tween(140),label="scan-progress")
                            LinearProgressIndicator(progress = { progress },modifier = Modifier.fillMaxWidth(),color = Orange)
                            Text("${scan.progress}% · демонстрационный прогресс",color = Muted,style=MaterialTheme.typography.labelMedium)
                            OutlinedButton(onClick = { scan = scan.cancel() },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text("Отменить") }
                        } else {
                            val completed=scan.report
                            if(completed!=null) {
                                Surface(color=Graphite,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
                                    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                        Text("Результат симуляции",style=MaterialTheme.typography.labelMedium,color=Orange)
                                        Text(completed.maker+" · "+completed.model,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                                        Text("Кодов: "+completed.faults.size+" · Активных: "+completed.faults.count{it.active},
                                            style=MaterialTheme.typography.bodyMedium)
                                        Text("Не является результатом проверки реального прицепа.",style=MaterialTheme.typography.bodySmall,color=Muted)
                                    }
                                }
                                Button(onClick={openedReport=completed},modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)) {
                                    Text("Открыть отчёт",fontWeight=FontWeight.Bold)
                                }
                                OutlinedButton(onClick={startScan()},enabled=electrical.canRunDemo,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) {
                                    Text("Повторить демо")
                                }
                            } else {
                                Button(onClick={startScan()},enabled=electrical.canRunDemo,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)) {
                                    Text(if(chosen==null) "Автопоиск" else "Начать демо-диагностику",fontWeight=FontWeight.Bold)
                                }
                            }
                            OutlinedButton(onClick={modulePickerOpen=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) {
                                Text(if(chosen==null) "Выбрать блок вручную" else "Сменить блок")
                            }
                            if(chosen!=null) {
                                TextButton(onClick={manualTargetId=null;scan=scan.reset()},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                                    Text("Вернуться к автопоиску")
                                }
                            }
                            if(!electrical.canRunDemo) Text("Запуск недоступен. Проверьте демонстрационный сценарий связи выше.",
                                style=MaterialTheme.typography.bodySmall,color=Red)
                        }
                    }
                }
                OutlinedButton(onClick = {
                    off()
                    scan = scan.cancel()
                    connectionGuideOpen = true
                },modifier = Modifier.fillMaxWidth()) {
                    Text("Справка: как подключиться")
                }
                OutlinedButton(onClick = { historyOpen = !historyOpen },enabled=!scan.running,modifier = Modifier.fillMaxWidth().heightIn(min=48.dp)) {
                    Text(if(historyOpen) "Скрыть историю" else "История демо-диагностики")
                }
                if(historyOpen) {
                    if(history.isEmpty() && legacyHistory.isEmpty()) MiniEmptyState("Отчётов пока нет","Здесь появятся результаты демонстрационной диагностики прицепа.")
                    val total=history.size+legacyHistory.size
                    val safePage=historyPage.coerceIn(0,miniReferenceLastPage(total))
                    val (reportPage,legacyPage)=miniTrailerHistoryPage(history,legacyHistory,safePage)
                    reportPage.forEach { report ->
                        Card(Modifier.fillMaxWidth().clickable { openedReport=report },colors=CardDefaults.cardColors(containerColor=Panel)) {
                            Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                                MiniTileScene("REPORT",Modifier.size(52.dp))
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)) {
                                    Text(report.maker+" · "+report.model,fontWeight=FontWeight.Bold)
                                    Text(reportDate(report.dateMs),fontSize=12.sp,color=Muted)
                                    Text("Демо · "+report.faults.size+" ошибок · "+report.faults.count{it.active}+" активных",fontSize=12.sp,color=Orange)
                                }
                                Text("›",fontSize=24.sp,color=Orange)
                            }
                        }
                    }
                    legacyPage.forEach { old ->
                        OutlinedButton(onClick={ openedLegacy=old },modifier=Modifier.fillMaxWidth()) {
                            Text(old+" · старый формат",fontSize=12.sp)
                        }
                    }
                    MiniReferencePager(safePage,total){historyPage=it}
                }
            }
        }
        // The parent screen provides the return action. A one-item tab bar
        // inside this demo was redundant; the legacy lighting code stays hidden.
        if(tab==0){
            HorizontalDivider(color = Line)
            Row(Modifier.fillMaxWidth().background(Panel).padding(6.dp)){
                NavTile("◎","Диагностика",false,Modifier.weight(1f)){off();tab=1}
            }
        }
    }
}

private fun demoCheckAdvice(component:String):String {
    val c=component.lowercase(java.util.Locale.ROOT)
    return when {
        "колес" in c || "колёс" in c || "abs" in c -> "Проверить разъём и проводку датчика, его сигнал, зазор и импульсное кольцо по документации."
        "давлен" in c && "клапан" !in c -> "Проверить фактическое давление и уточнить, внешний датчик или встроенный. Не считать один код доказательством поломки."
        "питан" in c || "can" in c -> "Проверить питание, массу, разъёмы и связь штатным оборудованием."
        else -> "Сохранить отчёт и передать на проверку специалисту по тормозной системе. Не заменять блок по одному коду."
    }
}

private fun reportDate(ms:Long)=java.text.DateFormat.getDateTimeInstance().format(java.util.Date(ms))

@Composable
private fun ReportContent(report:DemoReport) {
    Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=MaterialTheme.shapes.medium,modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("Симуляция · не реальный сеанс",color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.labelLarge)
            Text(report.maker+" · "+report.model,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(report.faults.size.toString()+" кодов · "+report.faults.count{it.active}+" активных в демо",style=MaterialTheme.typography.bodyMedium)
        }
    }
    CoverageRoadmap.byId(report.targetId)?.let { ModelPhoto(it,Modifier.fillMaxWidth().height(110.dp)) }
    report.examplePart?.let { Text("Пример номера детали: "+it,fontSize=13.sp) }
    Text("Условный серийный номер: "+report.serial,fontSize=12.sp,color=Muted)
    Text("ПО: демонстрационная версия · ответ симулятора получен",fontSize=12.sp,color=Green)
    Text(reportDate(report.dateMs)+" · "+(if(report.automatic) "Автопоиск" else "Ручной поиск"),fontSize=12.sp,color=Muted)
    Text("CAN: обмен в демо"+(report.canErrors?.let {" · ошибок CAN: "+it} ?: ""),fontSize=12.sp,color=Green)
    report.supplyMv?.let { Text("Напряжение в демо: "+(it/1000f)+" В",fontSize=12.sp) }
    report.minimumMv?.let { Text("Минимум: "+(it/1000f)+" В",fontSize=12.sp) }
    HorizontalDivider(color=Line)
    Text("Ошибки: "+report.faults.size,fontSize=17.sp,fontWeight=FontWeight.Bold)
    report.faults.sortedByDescending { it.active }.forEach { fault ->
        key(report.id,fault.code){
            val source=if(fault.reference) ReferenceSelection.forTarget(report.targetId).mapNotNull{edition->
                DisplayReferenceLookup.find(edition,fault.code)?.takeIf{it.exactPair&&it.component==fault.component&&it.condition==fault.description}?.source
            }.distinct().singleOrNull() else null
            val help=MiniFaultHelp(fault.code,fault.component,fault.description,
                "Учебный пример того, как блок может сообщить о проблеме. Это не результат проверки вашего прицепа.",
                demoCheckAdvice(fault.component),source,
                if(fault.active)"Активная · ДЕМО" else "Сохранённая · ДЕМО")
            MiniExpandedFaultCard(help,report.maker+" · "+report.model,
                repair=if(fault.reference)MiniFullRepairCatalog.displayForTarget(report.targetId,fault.code,fault.component,fault.description)else null,
                downloadedKey=if(fault.reference)MiniRepairKey.forTarget(report.targetId,fault.code,fault.component,fault.description)else null,
                materials=MiniRepairCatalog.modelMaterials(report.targetId),image={
                CoverageRoadmap.byId(report.targetId)?.let{
                    ModelPhoto(it,Modifier.fillMaxWidth().height(126.dp))
                    Text("Пример внешнего вида блока, не изображение неисправной детали.",style=MaterialTheme.typography.bodySmall)
                }
            },extra={
                Text(if(fault.reference)"Справочный код, статус смоделирован." else "Условный код DEMO, не заводской DTC.",
                    style=MaterialTheme.typography.bodySmall)
            })
        }
    }
    Text("Симуляция, не результат проверки реального прицепа.",fontSize=11.sp,color=Muted)
}

@Composable
private fun ElectricalStatusPanel(status:ElectricalPreview,scenario:DemoElectricalCase,expanded:Boolean,
    onExpand:()->Unit,onScenario:(DemoElectricalCase)->Unit) {
    fun volts(mv:Int?):String=mv?.let { String.format(java.util.Locale.forLanguageTag("ru-RU"),"%.1f В",it/1000f) } ?: "—"
    val supplyColor=when {
        status.supplyMv==null -> Muted
        scenario==DemoElectricalCase.SAG || scenario==DemoElectricalCase.NO_POWER -> Red
        else -> Green
    }
    fun stateColor(value:Boolean?)=when(value) { true -> Green; false -> Red; null -> Muted }
    Card(colors=CardDefaults.cardColors(containerColor=Panel),shape=RoundedCornerShape(14.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(9.dp)) {
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                Text(if(status.supplyMv==null) "Связь CAN" else "Питание и связь",fontSize=16.sp,fontWeight=FontWeight.Bold,modifier=Modifier.weight(1f))
                Text("ДЕМО",color=Orange,fontSize=11.sp,fontWeight=FontWeight.Bold)
            }
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                if(status.supplyMv!=null) ElectricalMetric("Питание",volts(status.supplyMv),supplyColor,Modifier.weight(1f))
                ElectricalMetric("CAN",when(status.canTraffic) { true -> "Обмен"; false -> "Нет обмена"; null -> "—" },
                    stateColor(status.canTraffic),Modifier.weight(1f))
            }
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                if(status.minimumMv!=null) Text("Мин. "+volts(status.minimumMv),color=supplyColor,fontSize=12.sp)
                Text("Ошибки CAN: "+(status.canErrors?.toString()?:"—"),color=Muted,fontSize=12.sp)
            }
            status.reason?.let { Text(it,color=Red,fontSize=12.sp,fontWeight=FontWeight.Bold) }
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).clickable(onClick=onExpand).heightIn(min=48.dp).padding(vertical=5.dp),
                verticalAlignment=Alignment.CenterVertically) {
                Text("Демо-сценарий: "+(if(scenario==DemoElectricalCase.NO_MEASUREMENT) "Нормальный обмен" else scenario.title),color=Orange,fontSize=12.sp,modifier=Modifier.weight(1f))
                Text(if(expanded) "▴" else "▾",color=Orange)
            }
            if(expanded) {
                for(option in listOf(DemoElectricalCase.NO_MEASUREMENT,DemoElectricalCase.NO_CAN)) {
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { onScenario(option) }.heightIn(min=48.dp).padding(5.dp),
                        verticalAlignment=Alignment.CenterVertically) {
                        RadioButton(selected=option==scenario,onClick={ onScenario(option) })
                        Text(if(option==DemoElectricalCase.NO_MEASUREMENT) "Нормальный обмен" else option.title,fontSize=13.sp)
                    }
                }
                Text("При отсутствии ответа проверить питание, массу и соединения. Прибор не измеряет массу отдельно и не определяет обрыв конкретного провода CAN.",
                    color=Muted,fontSize=11.sp)
            }
        }
    }
}
@Composable
private fun ElectricalMetric(label:String,value:String,color:Color,modifier:Modifier) {
    Column(modifier.background(Graphite,RoundedCornerShape(8.dp)).padding(horizontal=7.dp,vertical=8.dp),
        verticalArrangement=Arrangement.spacedBy(3.dp)) {
        Text(label,color=Muted,fontSize=11.sp)
        Text(value,color=color,fontSize=14.sp,fontWeight=FontWeight.Bold)
    }
}

@Composable
private fun Splash() {
    Box(Modifier.fillMaxSize().background(Graphite)) {
        // Preserve the landscape truck composition instead of cutting off the
        // cab and trailer by cropping it to a portrait screen.
        Box(Modifier.fillMaxWidth().align(Alignment.Center)){
            Image(painterResource(R.drawable.splash_truck), "Грузовик TrakSOS",
                Modifier.fillMaxWidth().aspectRatio(912f/460f),contentScale=ContentScale.Fit)
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(
                0f to Graphite,.16f to Color.Transparent,.80f to Color.Transparent,1f to Graphite)))
        }
        Box(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=28.dp,vertical=30.dp)){
            MiniLoadingLine(Modifier.align(Alignment.BottomCenter).widthIn(max=320.dp))
        }
    }
}

@Composable
private fun TrailerLighting(outputs:Set<Channel>) {
    TrailerScene(outputs)
}

@Composable
private fun Group(name:String,content:@Composable RowScope.()->Unit) {
    Column(Modifier.fillMaxWidth().background(Panel,RoundedCornerShape(12.dp)).border(1.dp,Line,RoundedCornerShape(12.dp)).padding(9.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(name,color=Color.White,fontWeight=FontWeight.Bold,fontSize=15.sp)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp),content=content)
    }
}

@Composable
private fun Tile(icon:String,label:String,active:Boolean,enabled:Boolean,modifier:Modifier=Modifier,glow:Boolean=active,onClick:()->Unit) {
    val edge by animateColorAsState(if(active) Orange.copy(alpha=if(glow) 1f else .55f) else Line, tween(140),label="edge")
    val bg by animateColorAsState(if(active) Color(0xFF58351B).copy(alpha=if(glow) 1f else .65f) else Color(0xFF171E26),tween(140),label="tile")
    val source=remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if(pressed) .96f else 1f,tween(120),label="press")
    Column(modifier.heightIn(min=70.dp).scale(scale).clip(RoundedCornerShape(14.dp)).background(Brush.verticalGradient(listOf(bg,Graphite))).border(1.dp,edge,RoundedCornerShape(14.dp))
        .clickable(interactionSource=source,indication=null,enabled=enabled,onClick=onClick).padding(horizontal=5.dp,vertical=10.dp),
        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
        Text(icon,color=if(active) Orange else Muted,fontSize=25.sp,fontWeight=FontWeight.Bold)
        Text(label,color=if(enabled) Color.White else Muted,fontSize=12.sp,textAlign=TextAlign.Center,lineHeight=15.sp)
    }
}

@Composable
private fun NavTile(icon:String,label:String,active:Boolean,modifier:Modifier,onClick:()->Unit) {
    Column(modifier.heightIn(min=57.dp).clip(RoundedCornerShape(10.dp)).clickable(onClick=onClick).padding(5.dp),
        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
        Text(icon,fontSize=23.sp,color=if(active) Orange else Muted)
        Text(label,fontWeight=FontWeight.Bold,color=if(active) Orange else Muted,fontSize=13.sp)
        Spacer(Modifier.height(3.dp))
        Box(Modifier.width(65.dp).height(3.dp).background(if(active) Orange else Color.Transparent,RoundedCornerShape(3.dp)))
    }
}

@Composable
private fun DemoFault(title:String,description:String,color:Color,expanded:Boolean,onClick:()->Unit) {
    Column(Modifier.fillMaxWidth().border(1.dp,Line,RoundedCornerShape(8.dp)).clickable(onClick=onClick).padding(10.dp)) {
        Text("⚠  "+title,color=color,fontWeight=FontWeight.Bold)
        Text(description,fontSize=12.sp)
        if(expanded) Text("Демонстрационный пример. Для точной расшифровки нужны проверенный профиль ЭБУ и исходный код ошибки.",color=Muted,fontSize=12.sp)
    }
}
