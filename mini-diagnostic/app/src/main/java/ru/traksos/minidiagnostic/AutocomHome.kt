package ru.traksos.minidiagnostic

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// SPP transport probe. Only explicit isolated-bench metadata mode writes to the VCI; no ECU commands.
@SuppressLint("MissingPermission")
private class SppProbe(context: Context) {
    private val adapter = (context.applicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    private val handler = Handler(Looper.getMainLooper())
    private var active: BluetoothSocket? = null
    @Volatile private var epoch = 0L
    fun supported(): Boolean = adapter != null
    fun enabled(): Boolean = adapter?.isEnabled == true
    fun paired(): List<BluetoothDevice> = if (adapter?.isEnabled == true)
        adapter.bondedDevices.orEmpty().sortedBy { it.name.orEmpty() } else emptyList()
    fun stop() {
        epoch++
        handler.removeCallbacksAndMessages(null)
        runCatching { active?.close() }
        active = null
    }
    fun start(device: BluetoothDevice, listen: Boolean = false, metadata: Boolean = false, identityOnly: Boolean = false, baseline: BenchCaptureReview? = null, progress: (String) -> Unit = {}, onMetadata: (BenchCaptureReview) -> Unit = {}, onPrivateTrace: (String) -> Unit = {}, result: (MiniBenchResult) -> Unit) {
        require(!(listen && metadata))
        require(!identityOnly || metadata)
        stop()
        val token = epoch
        fun fail(reason: String) = result(MiniBenchResult(MiniBenchOutcome.FAILED, reason))
        try {
            if (!supported()) { fail("Телефон не поддерживает Bluetooth Classic."); return }
            if (!enabled()) { fail("Bluetooth выключен. Включите его и повторите."); return }
            if (device.bondState != BluetoothDevice.BOND_BONDED) {
                fail("Сопряжение потеряно. Выполните сопряжение в настройках Android."); return
            }
        } catch (_: SecurityException) {
            fail("Нет разрешения на Bluetooth. Разрешите доступ к ближайшим устройствам."); return
        }
        // Cached UUIDs are advisory; RFCOMM performs the actual service lookup.
        val before = AutocomSppInfo.describe(
            runCatching { device.type }.getOrDefault(0),
            runCatching { device.uuids?.map { it.uuid.toString() } }.getOrNull())
        val started = SystemClock.elapsedRealtime()
        var latestProgress = before
        fun report(message: String) { handler.post { if (token == epoch) { latestProgress = message; progress(message) } } }
        fun privateTrace(value:String) { handler.post { if(token==epoch) onPrivateTrace(value) } }
        report(before + "\nОткрываем Bluetooth SPP…")
        val socket = try {
            device.createRfcommSocketToServiceRecord(UUID.fromString(AutocomSppInfo.SPP_UUID))
        } catch (_: Exception) {
            finishSocketCreationFailure(result, before); return
        }
        active = socket
        fun finish(message: MiniBenchResult) {
            if (token != epoch) return
            stop()
            result(message)
        }
        val timeout = Runnable {
            finish(MiniBenchResult(MiniBenchOutcome.FAILED,
                listOf(latestProgress, "Истекло время проверки SPP. Сокет закрыт. Проверьте питание, сопряжение и отсутствие другого активного клиента.").filter { it.isNotBlank() }.joinToString("\n")))
        }
        handler.postDelayed(timeout, 15000L)
        Thread {
            var observed: BenchCaptureReview? = null
            var connected = false
            var connectionInfo = before
            val message = try {
                socket.connect()
                connected = socket.isConnected
                val elapsed = SystemClock.elapsedRealtime() - started
                val after = AutocomSppInfo.describe(
                    runCatching { device.type }.getOrDefault(0),
                    runCatching { device.uuids?.map { it.uuid.toString() } }.getOrNull())
                connectionInfo = before + "\n" + AutocomSppInfo.connected(elapsed, after)
                if (token != epoch) return@Thread
                handler.post {
                    if (token == epoch) {
                        handler.removeCallbacks(timeout)
                        handler.postDelayed(timeout, if (metadata) 12000L else 5000L)
                    }
                }
                report(connectionInfo)
                if (!socket.isConnected) MiniBenchResult(MiniBenchOutcome.FAILED,"SPP недоступен или соединение отклонено")
                else if (metadata) metadataReceive(socket, identityOnly, baseline, { token == epoch }, { observed=it }, ::privateTrace) { report(connectionInfo + "\n" + it) }
                else if (!listen) MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"SPP соединение проверено. Сокет закрыт; команды не отправлялись.")
                else MiniBenchResult(MiniBenchOutcome.SPP_PASSIVE,passiveReceive(socket, ::privateTrace))
            } catch (_: SecurityException) {
                MiniBenchResult(MiniBenchOutcome.FAILED,"Разрешение Bluetooth отозвано. Сокет закрыт.")
            } catch (_: Exception) {
                MiniBenchResult(MiniBenchOutcome.FAILED,AutocomSppInfo.failure(connected,metadata))
            }
            handler.post {
                if(token==epoch && message.outcome==MiniBenchOutcome.SPP_CONNECTED)
                    observed?.let(onMetadata)
                finish(message.copy(message = connectionInfo + "\n" + message.message))
            }
        }.start()
    }

    private fun finishSocketCreationFailure(result:(MiniBenchResult)->Unit, info:String) {
        stop()
        result(MiniBenchResult(MiniBenchOutcome.FAILED,info+"\nНе удалось создать защищённый RFCOMM-сокет; команды не отправлялись."))
    }

    // Experimental USB-observed metadata requests over SPP. Isolated VCI only.
    // No handshake, relay, bus configuration, arbitrary TX, ECU request or retry.
    private fun metadataReceive(socket: BluetoothSocket, identityOnly:Boolean, baseline:BenchCaptureReview?, current: () -> Boolean, onComplete: (BenchCaptureReview) -> Unit, privateTrace: (String) -> Unit, report: (String) -> Unit): MiniBenchResult {
        val trace=AutocomPrivateBenchTrace(SystemClock.elapsedRealtime())
        val observations=mutableListOf<BenchMetaObservation>()
        val log = mutableListOf("Стенд Autocom: SPP подключён", "Тайм-аут ответа: 2200 мс; данные ECU не запрашиваются.")
        fun finish(reason: String, complete: Boolean = false) = MiniBenchResult(
            if (complete) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            (log + reason + "Сокет закрыт. Это данные адаптера, не диагностика ЭБУ.").joinToString("\n"))
        try {
            val input = socket.inputStream
            val output = socket.outputStream
            val buffer = ByteArray(65)
            for (key in AutocomMetadataPlan.keys(identityOnly)) {
                if (!current() || !socket.isConnected || input.available() != 0)
                    return finish("Остановлено: соединение закрыто или есть неожиданные данные")
                val exchange = AutocomMetadataExchange(2200L)
                val request = (key.command + "\r").toByteArray(Charsets.US_ASCII)
                log.add("TX " + key.command)
                report(log.joinToString("\n"))
                if (!current()) return finish("Проверка отменена")
                val started = SystemClock.elapsedRealtime()
                exchange.begin(key, started)
                output.write(request)
                trace.record(started,"TX",request)
                privateTrace(trace.render())
                output.flush()
                val raw = mutableListOf<Byte>()
                while (exchange.snapshot().state == ExchangeState.WAITING) {
                    if (!current()) return finish("Проверка отменена")
                    val now = SystemClock.elapsedRealtime()
                    if (exchange.tick(now).state != ExchangeState.WAITING) break
                    val available = input.available()
                    if (available == 0) { Thread.sleep(20); continue }
                    val n = input.read(buffer, 0, minOf(available, buffer.size, 65 - raw.size))
                    if (n <= 0) return finish("Чтение прервано")
                    val chunk = buffer.copyOf(n)
                    raw.addAll(chunk.toList())
                    val receivedAt=SystemClock.elapsedRealtime()
                    trace.record(receivedAt,"RX",chunk)
                    privateTrace(trace.render())
                    exchange.feed(chunk, receivedAt)
                    if (raw.size >= 65 && exchange.snapshot().state == ExchangeState.WAITING)
                        return finish("Ответ превышает допустимую длину")
                }
                val snap = exchange.snapshot()
                val elapsed = SystemClock.elapsedRealtime() - started
                val observation = snap.observation
                log.add(AutocomProbeReport.line(key, snap, raw.size, elapsed))
                report(log.joinToString("\n"))
                if (snap.state != ExchangeState.COMPLETE || observation == null)
                    return finish("Остановлено: " + (snap.failure?.name ?: "неизвестный ответ"))
                Thread.sleep(100)
                if (input.available() != 0) return finish("Остановлено: дополнительные данные после ответа")
                if(AutocomMetadataPlan.conflicts(baseline,observation))
                    return finish("Остановлено: ответ "+key.name+" расходится с загруженными метаданными USB. Дальнейшие запросы не отправлены.")
                observations.add(observation)
            }
            if(!current()||!socket.isConnected)return finish("Проверка прервана")
            if(identityOnly)return finish("Получен ответ CDP+ на запрос идентификации. Остальные команды не отправлялись. Модель и доступ к ЭБУ не подтверждены.",complete=true)
            val verified=AutocomLiveComparison.complete(observations)
                ?:return finish("Неполный набор метаданных")
            onComplete(verified)
            return finish("Все четыре ответа метаданных получены.", complete = true)
        } catch (_: Exception) {
            return finish("Обмен прерван; автоматического повтора нет.")
        }
    }

    // Runs only on the worker thread. Never accesses the output stream.
    private fun passiveReceive(socket: BluetoothSocket, privateTrace:(String)->Unit): String {
        val rx = AutocomPassiveRx()
        val input = socket.inputStream
        val buffer = ByteArray(256)
        val until = SystemClock.elapsedRealtime() + 3000L
        while (socket.isConnected && rx.remaining > 0 && SystemClock.elapsedRealtime() < until) {
            val available = input.available()
            if (available == 0) {
                Thread.sleep(40)
                continue
            }
            val count = input.read(buffer, 0, minOf(available, buffer.size, rx.remaining))
            if (count < 0) break
            if (count == 0) Thread.sleep(40)
            else rx.accept(buffer, count)
        }
        val s = rx.summary()
        if(s.bytes>0)privateTrace("RX HEX (первые до ${AutocomPassiveRx.PREVIEW_BYTES} байт):\n"+rx.hexPreview()+
            if(rx.previewTruncated())"\nПредпросмотр ограничен." else "")
        return "Пассивный приём: ${s.bytes} байт, ${s.candidateFrames} ASCII-кадров-кандидатов." +
            (if (s.limitReached) " Достигнут лимит." else "") +
            (if (s.bytes == 0) " Отсутствие данных без запросов допустимо." else "") +
            " Сокет закрыт; команды не отправлялись. Это не идентификация VCI и не чтение ЭБУ."
    }
}

@SuppressLint("MissingPermission")
@Composable
fun AutocomHome(trailerDemo: @Composable () -> Unit) {
    val context = LocalContext.current
    val probe = remember { SppProbe(context) }
    var benchState by remember { mutableStateOf(MiniBenchState().select(MiniAdapterKind.AUTOCOM)) }
    val adapterKind=benchState.adapter
    var ownBenchOpen by remember { mutableStateOf(false) }
    var devices by remember { mutableStateOf(emptyList<BluetoothDevice>()) }
    var selected by remember { mutableStateOf<BluetoothDevice?>(null) }
    var status by remember { mutableStateOf("Соединение не проверено") }
    var lastMode by remember { mutableStateOf("link") }
    var lastReport by remember { mutableStateOf("") }
    var privateLog by remember { mutableStateOf("") }
    var privateLogOpen by remember { mutableStateOf(false) }
    var liveMetadata by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbMetadata by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbImporting by remember { mutableStateOf(false) }
    var usbImportStatus by remember { mutableStateOf("") }
    var usbEpoch by remember { mutableStateOf(0L) }
    val importScope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var kind by remember { mutableStateOf(VehicleKind.TRUCK) }
    var maker by remember { mutableStateOf<TruckCandidate?>(null) }
    var family by remember { mutableStateOf<String?>(null) }
    var demo by remember { mutableStateOf(false) }
    var offlineOpen by remember { mutableStateOf(false) }
    var benchOpen by remember { mutableStateOf(false) }
    var usbProbeOpen by remember { mutableStateOf(false) }
    var listenConfirm by remember { mutableStateOf(false) }
    var metadataConfirm by remember { mutableStateOf(false) }
    var identityConfirm by remember { mutableStateOf(false) }
    var routeReviewOpen by remember { mutableStateOf(false) }
    var profileOpen by remember { mutableStateOf(false) }
    var partCatalogOpen by remember { mutableStateOf(false) }
    var gapsOpen by remember { mutableStateOf(false) }
    var miniAccountOpen by remember { mutableStateOf(false) }
    var advanced by remember { mutableStateOf(false) }
    var makerMenu by remember { mutableStateOf(false) }
    var familyMenu by remember { mutableStateOf(false) }
    var liveInfo by remember { mutableStateOf(false) }
    var kamazReadOpen by remember { mutableStateOf(false) }
    var mercedesReadOpen by remember { mutableStateOf(false) }
    fun allowed() = Build.VERSION.SDK_INT < 31 ||
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    fun clearPrivateLog(){privateLog="";privateLogOpen=false}
    fun clearUsb() { usbEpoch++; usbMetadata=null; usbImportStatus="" }
    fun refresh() {
        if (busy || benchState.adapter != MiniAdapterKind.AUTOCOM) return
        benchState=benchState.select(benchState.adapter)
        liveMetadata = null
        clearPrivateLog()
        clearUsb()
        val old = selected
        selected = null
        devices = emptyList()
        if (!allowed()) { status = "Разрешите доступ к ближайшим устройствам"; return }
        if (!probe.supported()) { status = "Bluetooth Classic недоступен на этом телефоне"; return }
        if (!runCatching { probe.enabled() }.getOrDefault(false)) {
            status = "Bluetooth выключен. Откройте настройки Bluetooth."; return
        }
        val found = runCatching { probe.paired() }
        devices = found.getOrDefault(emptyList())
        selected = devices.firstOrNull { it == old }
        status = when {
            found.isFailure -> "Не удалось получить устройства Bluetooth. Проверьте разрешение и повторите."
            devices.isEmpty() -> "Нет сопряжённых устройств. Включите Bluetooth и выполните сопряжение в настройках."
            selected != null -> "Адаптер выбран. Выполните проверку связи."
            else -> "Выберите свой Autocom в списке ниже."
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (benchState.adapter == MiniAdapterKind.AUTOCOM) {
            if (it) refresh() else { liveMetadata=null; clearPrivateLog(); clearUsb(); devices = emptyList(); selected = null; status = "Доступ к Bluetooth не разрешён. Разрешите «Ближайшие устройства» в настройках приложения." }
        }
    }
    val settings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (benchState.adapter == MiniAdapterKind.AUTOCOM && !busy) {
            if (allowed()) refresh() else permission.launch(Manifest.permission.BLUETOOTH_CONNECT)
        }
    }
    // Import before the probe: the Android system picker may stop this Activity.
    // No exemption from the rule that a stopped Activity closes all sockets.
    val usbPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val device=selected
        if(uri!=null && device!=null && !busy && !usbImporting && benchState.adapter==MiniAdapterKind.AUTOCOM){
            clearUsb()
            val token=usbEpoch
            usbImporting=true
            importScope.launch {
                try {
                    val imported=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use(AutocomUsbMetadataImport::read)
                    }
                    if(token==usbEpoch && selected==device && benchState.adapter==MiniAdapterKind.AUTOCOM && !busy){
                        usbMetadata=imported
                        usbImportStatus=if(imported==null)"Файл метаданных USB отклонён" else "USB загружен. Теперь выполните изолированную Bluetooth-проверку."
                    }
                } catch(e:kotlinx.coroutines.CancellationException){throw e}
                catch(_:Exception){if(token==usbEpoch)usbImportStatus="Не удалось открыть файл USB"}
                finally{usbImporting=false}
            }
        }
    }
    LaunchedEffect(adapterKind) {
        if (adapterKind == MiniAdapterKind.AUTOCOM && allowed()) refresh()
    }
    fun cancelProbe() {
        probe.stop(); liveMetadata=null; clearPrivateLog(); clearUsb(); benchState=benchState.cancel(); busy=false
        lastReport = status + "\nПроверка отменена. Сокет закрыт."
        status = lastReport
    }
    fun runProbe(mode: String) {
        if (busy || usbImporting) return
        val device = selected ?: run { status = "Выберите сопряжённый Autocom."; return }
        if (!allowed()) { status = "Разрешите доступ к Bluetooth."; return }
        liveMetadata = null
        clearPrivateLog()
        lastMode = mode
        lastReport = ""
        busy = true
        status = "Подключаемся к адаптеру…"
        benchState = benchState.begin()
        val token = benchState.epoch
        probe.start(device, listen = mode == "passive", metadata = mode == "metadata" || mode == "identity", identityOnly = mode == "identity", baseline = usbMetadata,
            progress = { message ->
                if (busy && benchState.epoch == token) status = message
            }, onMetadata={ review ->
                if (busy && benchState.epoch==token && selected==device && mode=="metadata") liveMetadata=review
            }, onPrivateTrace={rawTrace->
                if(busy&&benchState.epoch==token&&selected==device)privateLog=rawTrace
            }) { reply ->
            val next = benchState.complete(token, MiniAdapterKind.AUTOCOM, reply)
            if (next != benchState) {
                benchState = next; status = reply.message; lastReport = reply.message; busy = false
            }
        }
    }
    BackHandler(enabled = busy) { cancelProbe() }
    DisposableEffect(probe) {
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver { _,event ->
            if(event==Lifecycle.Event.ON_STOP){
                probe.stop()
                liveMetadata=null
                clearPrivateLog()
                clearUsb()
                if(benchState.adapter==MiniAdapterKind.AUTOCOM && busy){
                    benchState=benchState.cancel();busy=false;lastReport=status+"\nПроверка остановлена: приложение свёрнуто.";status=lastReport
                }
            }
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer);probe.stop() }
    }
    if(privateLogOpen&&privateLog.isNotBlank()) AlertDialog(
        onDismissRequest={privateLogOpen=false},title={Text("Локальная запись USB/Bluetooth")},
        text={
            Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text("Сырой Bluetooth-журнал может содержать серийный номер и другие идентификаторы. Не публикуйте его. Не входит в обычный отчёт.")
                SelectionContainer{Text(privateLog)}
                OutlinedButton(onClick={
                    val clipboard=context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                    clipboard?.setPrimaryClip(ClipData.newPlainText("TrakSOS private Bluetooth trace",privateLog))
                }){Text("Скопировать приватную запись")}
            }
        },confirmButton={TextButton(onClick={privateLogOpen=false}){Text("Закрыть")}})
    if (kamazReadOpen) KamazEngineReadDialog(onRawCapture = { kamazReadOpen = false; offlineOpen = true }, onClose = { kamazReadOpen = false })
    if (mercedesReadOpen) MercedesReadDialog(family.orEmpty(), onKwp = { mercedesReadOpen = false; routeReviewOpen = true }, onCan = { mercedesReadOpen = false; offlineOpen = true }, onClose = { mercedesReadOpen = false })
    if (liveInfo) AlertDialog(
        onDismissRequest = { liveInfo = false },
        title = { Text("Чтение ошибок автомобиля") },
        text = { Text("Активное чтение ЭБУ ещё не подтверждено и недоступно. Сейчас можно проверить Bluetooth и данные изолированного Autocom, либо разобрать ранее записанный диагностический ответ. Данные стенда не являются ошибками автомобиля.") },
        confirmButton = { TextButton(onClick = { liveInfo = false; if (kind == VehicleKind.TRUCK) offlineOpen = true else routeReviewOpen = true }) { Text("Разобрать запись") } },
        dismissButton = { TextButton(onClick = { liveInfo = false }) { Text("Закрыть") } }
    )
    if(identityConfirm) AlertDialog(
        onDismissRequest={identityConfirm=false},
        title={Text("Проверить ответ CDP+ на стенде")},
        text={Text("Только изолированный CDP+ со штатным стендовым питанием, без автомобиля, ЭБУ и конвертеров. Отправляется один опубликованный запрос идентификации VCI по Bluetooth. При неизвестной модели не продолжайте. Ответ не подтверждает чтение ЭБУ.")},
        confirmButton={TextButton(onClick={identityConfirm=false;runProbe("identity")}){Text("Подтверждаю изолированный стенд")}},
        dismissButton={TextButton(onClick={identityConfirm=false}){Text("Отмена")}}
    )
    if (metadataConfirm) AlertDialog(
        onDismissRequest = { metadataConfirm = false },
        title = { Text("Активная проверка Autocom на стенде") },
        text = { Text("Только CDP+ со штатным изолированным стендовым питанием, полностью отключённый от автомобиля, ЭБУ и конвертеров. Проверяем экспериментальные запросы метаданных VCI по Bluetooth. Не выполняется чтение ошибок автомобиля. Не продолжайте, если модель адаптера неизвестна. Сырая запись обмена доступна отдельно, может содержать серийный номер.") },
        confirmButton = { TextButton(onClick = {
            metadataConfirm = false
            runProbe("metadata")
        }) { Text("Подтверждаю изолированный стенд") } },
        dismissButton = { TextButton(onClick = { metadataConfirm = false }) { Text("Отмена") } }
    )
    if (listenConfirm) AlertDialog(
        onDismissRequest = { listenConfirm = false },
        title = { Text("Пассивный приём на стенде") },
        text = { Text("Используйте только изолированный Autocom со штатным стендовым питанием, без подключения к автомобилю, ЭБУ или конвертеру. Приложение не отправляет команды. До 256 байт временно доступны в отдельной приватной записи; нет автоматической отправки.") },
        confirmButton = { TextButton(onClick = {
            listenConfirm = false
            runProbe("passive")
        }) { Text("Подтверждаю, начать") } },
        dismissButton = { TextButton(onClick = { listenConfirm = false }) { Text("Отмена") } }
    )
    if (ownBenchOpen && adapterKind == MiniAdapterKind.TRAKSOS) {
        BenchBleDialog(onStarted={
            benchState=benchState.cancel().begin()
        },onResult={ reply ->
            benchState=benchState.complete(benchState.epoch,MiniAdapterKind.TRAKSOS,reply)
        }) { ownBenchOpen=false;benchState=benchState.cancel() }
    }
    if (usbProbeOpen && adapterKind == MiniAdapterKind.AUTOCOM) AutocomUsbProbeDialog { usbProbeOpen=false }
    if (benchOpen && adapterKind == MiniAdapterKind.AUTOCOM) AutocomBenchDialog(liveMetadata=liveMetadata) { benchOpen = false }
    if (miniAccountOpen) MiniAccountDialog { miniAccountOpen=false }
    if (gapsOpen) MiniGapDialog(kind){gapsOpen=false}
    if (partCatalogOpen) MiniPartCatalogDialog(kind) { partCatalogOpen=false }
    if (profileOpen) TruckEcuProfileDialog(maker?.maker.orEmpty(),family.orEmpty()) { profileOpen = false }
    if (routeReviewOpen) AutocomRecordedRouteDialog(kind,
        listOfNotNull(maker?.maker,family).joinToString(" · ").ifBlank { "Модель не выбрана" }) { routeReviewOpen = false }
    if (offlineOpen) TruckOfflineDialog(listOfNotNull(maker?.maker,family).joinToString(" · ").ifBlank { "Модель не выбрана" }) { offlineOpen=false }
    if (demo) {
        BackHandler { demo = false }
        Column(Modifier.fillMaxSize()) {
            TextButton(onClick = { demo = false }, modifier = Modifier.statusBarsPadding()) { Text("‹ Тягач / прицеп") }
            Box(Modifier.weight(1f)) { trailerDemo() }
        }
        return
    }
    Column(Modifier.fillMaxSize().systemBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Image(painterResource(R.drawable.traksos_logo), "TrakSOS", Modifier.fillMaxWidth().height(42.dp))
        Text("Mini Diagnostic", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text("1. Выберите адаптер",fontWeight = FontWeight.Bold)
        MiniAdapterKind.entries.forEach { option ->
            OutlinedButton(onClick={
                if(adapterKind!=option) {
                    probe.stop(); liveMetadata=null; clearPrivateLog(); clearUsb(); busy=false; selected=null; devices=emptyList(); status="Соединение не проверено"
                    ownBenchOpen=false; benchOpen=false; usbProbeOpen=false; listenConfirm=false; metadataConfirm=false; identityConfirm=false; benchState=benchState.select(option)
                }
            },enabled=!busy,modifier=Modifier.fillMaxWidth()) {
                Text((if(adapterKind==option) "✓ " else "")+option.title+" · "+option.transport)
            }
        }
        Text("Тестовая версия · проверка связи на стенде", style = MaterialTheme.typography.bodyMedium)
        if(adapterKind==MiniAdapterKind.TRAKSOS) {
            Text("Стендовая проверка собственного ESP32 без подключения к автомобилю.")
            OutlinedButton(onClick={ownBenchOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Проверить TrakSOS Mini (BLE)") }
        }
        if(adapterKind==MiniAdapterKind.AUTOCOM) {
        OutlinedButton(onClick={usbProbeOpen=true},enabled=!busy&&!usbImporting,modifier=Modifier.fillMaxWidth()){Text("Проверить Autocom через USB OTG")}
        Text("2. Подключение Bluetooth", fontWeight = FontWeight.Bold)
        OutlinedButton(onClick = {
            runCatching { settings.launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) }
                .onFailure { status = "Не удалось открыть настройки. Откройте Bluetooth вручную." }
        }, enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Открыть настройки Bluetooth") }
        Button(onClick = { if (allowed()) refresh() else permission.launch(Manifest.permission.BLUETOOTH_CONNECT) },
            enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Обновить список адаптеров") }
        if (devices.isEmpty()) Text("После сопряжения вернитесь сюда и обновите список.", style = MaterialTheme.typography.bodySmall)
        devices.forEach { device ->
            val label = if (allowed()) runCatching { (device.name ?: "Без имени") + " · " + device.address }
                .getOrDefault("Устройство") else "Устройство"
            OutlinedButton(onClick = { selected = device; liveMetadata=null; clearPrivateLog(); clearUsb(); benchState=benchState.select(adapterKind); status = "Адаптер выбран. Выполните проверку связи."; lastReport = "" },
                enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text((if (selected == device) "✓ " else "") + label)
            }
        }
        Text("3. Проверка адаптера", fontWeight = FontWeight.Bold)
        OutlinedButton(onClick={
            liveMetadata=null
            clearUsb()
            usbPicker.launch(arrayOf("text/plain","application/octet-stream"))
        },enabled=selected!=null&&!busy&&!usbImporting&&allowed(),modifier=Modifier.fillMaxWidth()){
            Text("Загрузить USB перед проверкой Bluetooth")
        }
        if(usbImporting)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
        if(usbImportStatus.isNotBlank())Text(usbImportStatus)
        if(usbMetadata!=null&&!busy)TextButton(onClick={clearUsb()}){Text("Удалить данные USB из памяти")}
        if (selected == null) Text("Сначала выберите сопряжённый Autocom.", style = MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick = {
            runProbe("link")
        }, enabled = selected != null && !busy && allowed(), modifier = Modifier.fillMaxWidth()) {
            Text("Проверить Bluetooth (без команд)")
        }
        OutlinedButton(onClick={identityConfirm=true},enabled=selected!=null&&!busy&&!usbImporting&&allowed(),modifier=Modifier.fillMaxWidth()){
            Text("Проверить ответ CDP+ (один запрос, стенд)")
        }
        Button(onClick = { metadataConfirm = true },
            enabled = selected != null && !busy && !usbImporting && allowed(), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
            Text("Прочитать данные Autocom (стенд)")
        }
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Результат проверки", fontWeight = FontWeight.Bold)
                if (busy) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                SelectionContainer { Text(status) }
                if (busy) OutlinedButton(onClick = { cancelProbe() }, modifier = Modifier.fillMaxWidth()) { Text("Отменить проверку") }
                if (!busy && benchState.result != null) {
                    if(privateLog.isNotBlank()) OutlinedButton(onClick={privateLogOpen=true},modifier=Modifier.fillMaxWidth()){Text("Открыть приватную запись TX/RX")}
                    val bt=liveMetadata
                    val usb=usbMetadata
                    val comparison=remember(usb,bt){if(usb!=null&&bt!=null)AutocomBenchComparison.compare(usb,bt)else null}
                    if(comparison!=null){
                        val compared=comparison
                        Text(when(compared.outcome){
                            BenchComparisonOutcome.MATCHING_OBSERVATIONS -> "USB и Bluetooth: метаданные совпадают"
                            BenchComparisonOutcome.CONFLICT -> "USB и Bluetooth: расхождение"
                            BenchComparisonOutcome.INCOMPLETE -> "USB и Bluetooth: недостаточно данных"
                        },fontWeight=FontWeight.Bold)
                        compared.notes.forEach{Text(it)}
                        Text("Это проверка метаданных адаптера, не чтение ЭБУ.")
                    }
                    if(bt!=null) OutlinedButton(onClick={benchOpen=true},modifier=Modifier.fillMaxWidth()){Text("Сравнить с текстовой записью USB")}
                    if (selected != null && allowed() && benchState.result?.outcome in listOf(MiniBenchOutcome.FAILED, MiniBenchOutcome.CANCELLED)) {
                        OutlinedButton(onClick = {
                            when (lastMode) { "identity" -> identityConfirm = true; "metadata" -> metadataConfirm = true; "passive" -> listenConfirm = true; else -> runProbe("link") }
                        }, modifier = Modifier.fillMaxWidth()) { Text("Повторить проверку") }
                    }
                    var copied by remember(status,comparison) { mutableStateOf(false) }
                    TextButton(onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        if (clipboard != null) {
                            val outcome=benchState.result?.outcome
                            if(outcome!=null){
                                val report=AutocomSupportReport.render(BuildConfig.VERSION_CODE,lastMode,outcome,
                                    bt,usb,comparison,lastReport.ifBlank { status })
                                clipboard.setPrimaryClip(ClipData.newPlainText("TrakSOS Autocom",report))
                                copied = true
                            }
                        }
                    }) { Text(if (copied) "Отчёт скопирован" else "Скопировать отчёт") }
                }
            }
        }
        TextButton(onClick = { advanced = !advanced }, enabled = !busy) {
            Text(if (advanced) "Скрыть дополнительные проверки" else "Дополнительные проверки")
        }
        if (advanced) {
            OutlinedButton(onClick = { listenConfirm = true },
                enabled = selected != null && !busy && allowed(), modifier = Modifier.fillMaxWidth()) { Text("Пассивный приём на стенде") }
            OutlinedButton(onClick = { benchOpen = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Разбор записанного обмена Autocom") }
        }
        }
        benchState.result?.let { last ->
            Text("Последняя стендовая проверка: "+last.outcome.title)
            if(adapterKind==MiniAdapterKind.TRAKSOS) Text(last.message)
            Text("Это не открытый сеанс и не подтверждение связи с ЭБУ.")
        }
        HorizontalDivider()
        Text("4. Выберите технику", fontWeight = FontWeight.Bold)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            VehicleKind.entries.forEach { option ->
                OutlinedButton(onClick = { kind = option; maker = null; family = null },
                    modifier = Modifier.weight(1f), enabled = !busy) {
                    Text((if (kind == option) "✓ " else "") + option.title)
                }
            }
        }
        if (kind == VehicleKind.TRUCK) {
            Text("Марка грузовика")
            Box(Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = { makerMenu = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    Text((maker?.maker ?: "Выбрать марку") + " ▾")
                }
                DropdownMenu(expanded = makerMenu, onDismissRequest = { makerMenu = false }, modifier = Modifier.heightIn(max = 360.dp)) {
                    TruckCatalog.candidates.forEach { item ->
                        DropdownMenuItem(text = { Text(item.maker) }, onClick = {
                            maker = item; family = null; makerMenu = false
                        })
                    }
                }
            }
            maker?.let { item ->
                Box(Modifier.fillMaxWidth()) {
                    OutlinedButton(onClick = { familyMenu = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                        Text((family ?: "Выбрать семейство") + " ▾")
                    }
                    DropdownMenu(expanded = familyMenu, onDismissRequest = { familyMenu = false }, modifier = Modifier.heightIn(max = 360.dp)) {
                        item.families.forEach { model ->
                            DropdownMenuItem(text = { Text(model) }, onClick = { family = model; familyMenu = false })
                        }
                    }
                }
            }
            Text("Выбор модели не подтверждает совместимость. Профили ЭБУ ещё проверяются.")
            OutlinedButton(onClick={profileOpen=true},enabled=!busy && maker!=null && family!=null,
                modifier=Modifier.fillMaxWidth()) { Text("Профиль ЭБУ и системы") }
            OutlinedButton(onClick={offlineOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()) { Text("Разбор записанных ответов и журнал") }
        } else {
            Text("ISO 7638 — через проверенный интерфейс ISO 11992; боковой / прямой разъём — только по подтверждённому профилю выбранного адаптера.")
            OutlinedButton(onClick = { demo = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text("База прицепов и демо-диагностика")
            }
        }
        OutlinedButton(onClick={partCatalogOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()) { Text("Поиск ЭБУ по артикулу") }
        OutlinedButton(onClick={gapsOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Журнал неизвестных ответов")}
        OutlinedButton(onClick = { routeReviewOpen = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("Разбор записи по маршруту")
        }
        OutlinedButton(onClick={miniAccountOpen=true},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Подписка и личный кабинет")}
        MiniReleaseButton(enabled=!busy)
        if (kind == VehicleKind.TRUCK && maker?.maker == "КамАЗ") {
            Button(onClick = { kamazReadOpen = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("КамАЗ: ошибки двигателя (импорт)") }
        }
        if (kind == VehicleKind.TRUCK && maker?.maker == "Mercedes-Benz" && family != null) {
            Button(onClick = { mercedesReadOpen = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Mercedes: диагностика блоков") }
        }
        OutlinedButton(onClick = { liveInfo = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Прямое чтение ЭБУ — статус готовности") }
        Text("Справочники и офлайн-разбор доступны без адаптера. Демо и стендовые проверки не являются реальной диагностикой.")
    }
}
