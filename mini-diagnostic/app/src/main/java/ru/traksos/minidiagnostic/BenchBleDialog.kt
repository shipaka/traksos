package ru.traksos.minidiagnostic

import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

@Composable
fun BenchBleDialog(onStarted:()->Unit={},onResult:(MiniBenchResult)->Unit={},onDismiss: () -> Unit) {
    val context = LocalContext.current
    var authOpen by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("Подключите только ESP32 к USB, без прицепа и силовой платы.") }
    val resultCallback by rememberUpdatedState(onResult)
    val startCallback by rememberUpdatedState(onStarted)
    val probe = remember { BenchBleProbe(context,onResult={resultCallback(it)}) { status = it } }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (probe.permitted()) { startCallback();probe.start() } else status = "Доступ к Bluetooth не предоставлен"
    }
    DisposableEffect(probe) {
        val lifecycle = (context as? ComponentActivity)?.lifecycle
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) {
                probe.stop()
                status = "Проверка остановлена"
                resultCallback(MiniBenchResult(MiniBenchOutcome.CANCELLED,status))
            }
        }
        lifecycle?.addObserver(observer)
        onDispose {
            lifecycle?.removeObserver(observer)
            probe.stop()
        }
    }
    if(authOpen){MiniAuthBleDialog{authOpen=false};return}
    AlertDialog(onDismissRequest = { probe.stop(); onDismiss() },
        title = { Text("Проверка Bluetooth") },
        text = { androidx.compose.foundation.layout.Column {
            Text(status + "\n\nПроверка версии, виртуального обмена и синтетических окон CAN/K-line (если поддерживаются прошивкой). Не управляет физическим освещением или EBS.")
            TextButton(onClick={probe.stop();resultCallback(MiniBenchResult(MiniBenchOutcome.CANCELLED,"Стендовая проверка остановлена"));authOpen=true}){Text("Защищённый стенд ESP32")}
        } },
        confirmButton = {
            TextButton(onClick = {
                if (probe.permitted()) { startCallback();probe.start() } else permissionLauncher.launch(BenchBleProbe.permissions())
            }) { Text("Найти ESP32") }
        },
        dismissButton = { TextButton(onClick = { probe.stop(); onDismiss() }) { Text("Закрыть") } })
}
