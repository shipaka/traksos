package ru.traksos.minidiagnostic

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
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

// SPP transport probe. Only explicit isolated-bench metadata mode writes to the VCI; no ECU commands.
@SuppressLint("MissingPermission")
private class SppProbe(context: Context) {
    private val adapter = (context.applicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    private val handler = Handler(Looper.getMainLooper())
    private var active: BluetoothSocket? = null
    private var epoch = 0L
    fun paired(): List<BluetoothDevice> = if (adapter?.isEnabled == true)
        adapter.bondedDevices.orEmpty().sortedBy { it.name.orEmpty() } else emptyList()
    fun stop() {
        epoch++
        handler.removeCallbacksAndMessages(null)
        runCatching { active?.close() }
        active = null
    }
    fun start(device: BluetoothDevice, listen: Boolean = false, metadata: Boolean = false, result: (MiniBenchResult) -> Unit) {
        require(!(listen && metadata))
        stop()
        val token = epoch
        val socket = try {
            device.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"))
        } catch (_: Exception) {
            result(MiniBenchResult(MiniBenchOutcome.FAILED,"Не удалось открыть RFCOMM")); return
        }
        active = socket
        fun finish(message: MiniBenchResult) {
            if (token != epoch) return
            stop()
            result(message)
        }
        handler.postDelayed({ finish(MiniBenchResult(MiniBenchOutcome.FAILED,"Истекло время проверки SPP; сокет закрыт")) }, if (metadata) 22000L else if (listen) 16000L else 12000L)
        Thread {
            val message = try {
                socket.connect()
                if (!socket.isConnected) MiniBenchResult(MiniBenchOutcome.FAILED,"SPP недоступен или соединение отклонено")
                else if (metadata) metadataReceive(socket)
                else if (!listen) MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"SPP соединение проверено. Сокет закрыт; команды не отправлялись.")
                else MiniBenchResult(MiniBenchOutcome.SPP_PASSIVE,passiveReceive(socket))
            } catch (_: Exception) {
                MiniBenchResult(MiniBenchOutcome.FAILED,if (metadata) "Ошибка SPP; запрос метаданных мог быть отправлен. Сокет закрыт." else "Ошибка соединения или чтения SPP; команды не отправлялись")
            }
            handler.post { finish(message) }
        }.start()
    }

    // Experimental USB-observed metadata requests over SPP. Isolated VCI only.
    // No handshake, relay, bus configuration, arbitrary TX, ECU request or retry.
    private fun metadataReceive(socket: BluetoothSocket): MiniBenchResult {
        val log = mutableListOf("Стенд Autocom: SPP подключён")
        var identity = false
        fun finish(reason: String) = MiniBenchResult(
            if (identity) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
            (log + reason + "Сокет закрыт. Это данные адаптера, не диагностика ЭБУ.").joinToString("\n"))
        try {
            val input = socket.inputStream
            val output = socket.outputStream
            val buffer = ByteArray(65)
            for (key in listOf(BenchMetaKey.DEVICE, BenchMetaKey.SERIAL, BenchMetaKey.FIRMWARE, BenchMetaKey.VOLTAGE)) {
                if (!socket.isConnected || input.available() != 0)
                    return finish("Остановлено: соединение закрыто или есть неожиданные данные")
                val exchange = AutocomMetadataExchange(1500L)
                exchange.begin(key, SystemClock.elapsedRealtime())
                val request = key.command + "\r"
                log.add("TX " + key.command)
                output.write(request.toByteArray(Charsets.US_ASCII))
                output.flush()
                val raw = mutableListOf<Byte>()
                while (exchange.snapshot().state == ExchangeState.WAITING) {
                    val now = SystemClock.elapsedRealtime()
                    if (exchange.tick(now).state != ExchangeState.WAITING) break
                    val available = input.available()
                    if (available == 0) { Thread.sleep(20); continue }
                    val n = input.read(buffer, 0, minOf(available, buffer.size, 65 - raw.size))
                    if (n <= 0) return finish("Чтение прервано")
                    val chunk = buffer.copyOf(n)
                    raw.addAll(chunk.toList())
                    exchange.feed(chunk, SystemClock.elapsedRealtime())
                    if (raw.size >= 65 && exchange.snapshot().state == ExchangeState.WAITING)
                        return finish("Ответ превышает допустимую длину")
                }
                val snap = exchange.snapshot()
                val printable = raw.map { b ->
                    val n = b.toInt() and 255
                    if (n in 32..126) n.toChar().toString() else if (n == 13) "\\r" else "\\x" + n.toString(16).padStart(2,'0')
                }.joinToString("")
                log.add("RX " + printable.ifEmpty { "(нет данных)" })
                val observation = snap.observation
                if (snap.state != ExchangeState.COMPLETE || observation == null)
                    return finish("Остановлено: " + (snap.failure?.name ?: "неизвестный ответ"))
                if (key == BenchMetaKey.DEVICE) identity = true
                val label = when (key) {
                    BenchMetaKey.DEVICE -> "Модель VCI: " + observation.value
                    BenchMetaKey.SERIAL -> "Серийный номер (кандидат): " + observation.value
                    BenchMetaKey.FIRMWARE -> "Версия прошивки (кандидат): " + observation.value
                    BenchMetaKey.VOLTAGE -> if (observation.prefix == 0) {
                        val cv = observation.value.toInt()
                        "Напряжение на входе VCI (кандидат): " + (cv / 100) + "." + (cv % 100).toString().padStart(2, '0') + " В"
                    } else "Не подтверждён формат напряжения"
                }
                log.add(label)
                Thread.sleep(100)
                if (input.available() != 0) return finish("Остановлено: дополнительные данные после ответа")
            }
            return finish("Запросы метаданных завершены.")
        } catch (_: Exception) {
            return finish("Обмен прерван; автоматического повтора нет.")
        }
    }

    // Runs only on the worker thread. Never accesses the output stream.
    private fun passiveReceive(socket: BluetoothSocket): String {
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
    var benchState by remember { mutableStateOf(MiniBenchState()) }
    val adapterKind=benchState.adapter
    var ownBenchOpen by remember { mutableStateOf(false) }
    var devices by remember { mutableStateOf(emptyList<BluetoothDevice>()) }
    var selected by remember { mutableStateOf<BluetoothDevice?>(null) }
    var status by remember { mutableStateOf("Соединение не проверено") }
    var busy by remember { mutableStateOf(false) }
    var kind by remember { mutableStateOf(VehicleKind.TRUCK) }
    var maker by remember { mutableStateOf<TruckCandidate?>(null) }
    var family by remember { mutableStateOf<String?>(null) }
    var demo by remember { mutableStateOf(false) }
    var offlineOpen by remember { mutableStateOf(false) }
    var benchOpen by remember { mutableStateOf(false) }
    var listenConfirm by remember { mutableStateOf(false) }
    var metadataConfirm by remember { mutableStateOf(false) }
    var routeReviewOpen by remember { mutableStateOf(false) }
    var profileOpen by remember { mutableStateOf(false) }
    var partCatalogOpen by remember { mutableStateOf(false) }
    var gapsOpen by remember { mutableStateOf(false) }
    var miniAccountOpen by remember { mutableStateOf(false) }
    fun refresh() {
        benchState=benchState.select(benchState.adapter)
        devices = runCatching { probe.paired() }.getOrDefault(emptyList())
        selected = null
        status = if (devices.isEmpty()) "Нет сопряжённых устройств или Bluetooth выключен" else "Выберите именно ваш Autocom"
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (adapterKind == MiniAdapterKind.AUTOCOM) {
            if (it) refresh() else status = "Нет разрешения на Bluetooth"
        }
    }
    fun allowed() = Build.VERSION.SDK_INT < 31 ||
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
    DisposableEffect(probe) {
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver { _,event ->
            if(event==Lifecycle.Event.ON_STOP){
                probe.stop()
                if(benchState.adapter==MiniAdapterKind.AUTOCOM && busy){
                    benchState=benchState.cancel();busy=false;status="Проверка остановлена"
                }
            }
        }
        lifecycle?.addObserver(observer)
        onDispose { lifecycle?.removeObserver(observer);probe.stop() }
    }
    if (metadataConfirm) AlertDialog(
        onDismissRequest = { metadataConfirm = false },
        title = { Text("Активная проверка Autocom на стенде") },
        text = { Text("Только CDP+ со штатным изолированным стендовым питанием, полностью отключённый от автомобиля, ЭБУ и конвертеров. Проверяем экспериментальные запросы метаданных VCI по Bluetooth. Не выполняется чтение ошибок автомобиля. Не продолжайте, если модель адаптера неизвестна.") },
        confirmButton = { TextButton(onClick = {
            metadataConfirm = false
            val device = selected
            if (device != null && !busy && allowed()) {
                busy = true
                status = "Запрашиваем метаданные VCI…"
                benchState = benchState.begin()
                val token = benchState.epoch
                probe.start(device, metadata = true) { reply ->
                    val next = benchState.complete(token, MiniAdapterKind.AUTOCOM, reply)
                    if (next != benchState) { benchState = next; status = reply.message; busy = false }
                }
            }
        }) { Text("Подтверждаю изолированный стенд") } },
        dismissButton = { TextButton(onClick = { metadataConfirm = false }) { Text("Отмена") } }
    )
    if (listenConfirm) AlertDialog(
        onDismissRequest = { listenConfirm = false },
        title = { Text("Пассивный приём на стенде") },
        text = { Text("Используйте только изолированный Autocom со штатным стендовым питанием, без подключения к автомобилю, ЭБУ или конвертеру. Приложение не отправляет команды и не сохраняет полученные байты.") },
        confirmButton = { TextButton(onClick = {
            listenConfirm = false
            val device = selected
            if (device != null && !busy && allowed()) {
                busy = true
                status = "Пассивное ожидание данных…"
                benchState=benchState.begin()
                val token=benchState.epoch
                probe.start(device, listen = true) { reply ->
                    val next=benchState.complete(token,MiniAdapterKind.AUTOCOM,reply)
                    if(next!=benchState){benchState=next;status=reply.message;busy=false}
                }
            }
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
    if (benchOpen && adapterKind == MiniAdapterKind.AUTOCOM) AutocomBenchDialog { benchOpen = false }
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
        Text("Выберите адаптер",fontWeight = FontWeight.Bold)
        MiniAdapterKind.entries.forEach { option ->
            OutlinedButton(onClick={
                if(adapterKind!=option) {
                    probe.stop(); busy=false; selected=null; devices=emptyList(); status="Соединение не проверено"
                    ownBenchOpen=false; benchOpen=false; listenConfirm=false; metadataConfirm=false; benchState=benchState.select(option)
                }
            },enabled=!busy,modifier=Modifier.fillMaxWidth()) {
                Text((if(adapterKind==option) "✓ " else "")+option.title+" · "+option.transport)
            }
        }
        Text("Экспериментальная проверка связи. Реальное чтение ЭБУ пока заблокировано.")
        if(adapterKind==MiniAdapterKind.TRAKSOS) {
            Text("Стендовая проверка собственного ESP32 без подключения к автомобилю.")
            OutlinedButton(onClick={ownBenchOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Проверить TrakSOS Mini (BLE)") }
        }
        if(adapterKind==MiniAdapterKind.AUTOCOM) {
        OutlinedButton(onClick = { context.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) },
            enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Сопряжение в настройках Android") }
        Button(onClick = { if (allowed()) refresh() else permission.launch(Manifest.permission.BLUETOOTH_CONNECT) },
            enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Найти сопряжённые адаптеры") }
        devices.forEach { device ->
            val label = if (allowed()) runCatching { (device.name ?: "Без имени") + " · " + device.address }
                .getOrDefault("Устройство") else "Устройство"
            OutlinedButton(onClick = { selected = device; benchState=benchState.select(adapterKind); status = "Соединение не проверено" },
                enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text((if (selected == device) "✓ " else "") + label)
            }
        }
        Button(onClick = {
            val device = selected ?: return@Button
            busy = true
            status = "Проверка SPP…"
            benchState=benchState.begin()
            val token=benchState.epoch
            probe.start(device) { reply ->
                val next=benchState.complete(token,MiniAdapterKind.AUTOCOM,reply)
                if(next!=benchState){benchState=next;status=reply.message;busy=false}
            }
        }, enabled = selected != null && !busy && allowed(), modifier = Modifier.fillMaxWidth()) {
            Text("Проверить Bluetooth (без команд)")
        }
        OutlinedButton(onClick = { listenConfirm = true },
            enabled = selected != null && !busy && allowed(), modifier = Modifier.fillMaxWidth()) {
            Text("Пассивный приём на стенде")
        }
        OutlinedButton(onClick = { metadataConfirm = true },
            enabled = selected != null && !busy && allowed(), modifier = Modifier.fillMaxWidth()) {
            Text("Прочитать данные Autocom (стенд)")
        }
        if (busy) TextButton(onClick = { probe.stop(); benchState=benchState.cancel(); busy = false; status = "Отменено" }) { Text("Отменить") }
        SelectionContainer { Text(status) }
        OutlinedButton(onClick = { benchOpen = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("Разбор записанного обмена Autocom")
        }
        }
        benchState.result?.let { last ->
            Text("Последняя стендовая проверка: "+last.outcome.title)
            if(adapterKind==MiniAdapterKind.TRAKSOS) Text(last.message)
            Text("Это не открытый сеанс и не подтверждение связи с ЭБУ.")
        }
        HorizontalDivider()
        Text("Выберите тип техники", fontWeight = FontWeight.Bold)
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
            TruckCatalog.candidates.forEach { item ->
                OutlinedButton(onClick = { maker = item; family = null }, modifier = Modifier.fillMaxWidth()) {
                    Text((if (maker == item) "✓ " else "") + item.maker)
                }
                if (maker == item) item.families.forEach { model ->
                    TextButton(onClick = { family = model }) { Text((if (family == model) "✓ " else "") + model) }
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
        Button(onClick = {}, enabled = false, modifier = Modifier.fillMaxWidth()) { Text("Чтение ЭБУ — пока недоступно") }
        Text("Справочники и офлайн-разбор доступны без адаптера. Демо и стендовые проверки не являются реальной диагностикой.")
    }
}
