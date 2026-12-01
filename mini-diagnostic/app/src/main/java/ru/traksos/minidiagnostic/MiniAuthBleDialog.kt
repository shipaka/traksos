package ru.traksos.minidiagnostic

import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

@Composable
internal fun MiniAuthBleDialog(onClose:()->Unit){
    val context=LocalContext.current
    var id by remember{mutableStateOf("")}
    var status by remember{mutableStateOf("Только ESP32 с USB, без автомобиля. Требуется ранее сохранённый индивидуальный ключ.")}
    val probe=remember{MiniAuthBleProbe(context){status=it}}
    fun parsed():ByteArray?=id.takeIf{it.matches(Regex("[0-9A-Fa-f]{32}"))}?.chunked(2)?.map{it.toInt(16).toByte()}?.toByteArray()
    fun launch(){parsed()?.let{probe.start(it)}}
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){
        if(BenchBleProbe.permissions().all{p->context.checkSelfPermission(p)==android.content.pm.PackageManager.PERMISSION_GRANTED})launch()
        else status="Bluetooth недоступен без разрешения"
    }
    DisposableEffect(probe){
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP){probe.stop();status="Проверка остановлена"}}
        lifecycle?.addObserver(observer)
        onDispose{lifecycle?.removeObserver(observer);probe.stop()}
    }
    AlertDialog(onDismissRequest={probe.stop();onClose()},title={Text("Защищённый стенд ESP32")},text={
        Column{
            Text(status)
            OutlinedTextField(id,{if(it.length<=32){probe.stop();id=it}},label={Text("ID адаптера (32 HEX)")},singleLine=true)
            Text("Проверяется авторизация и три контрольных сообщения. Диагностика ЭБУ не запускается.")
        }
    },confirmButton={TextButton(enabled=parsed()!=null,onClick={
        if(BenchBleProbe.permissions().all{context.checkSelfPermission(it)==android.content.pm.PackageManager.PERMISSION_GRANTED})launch()
        else permission.launch(BenchBleProbe.permissions())
    }){Text("Проверить")}},dismissButton={TextButton(onClick={probe.stop();onClose()}){Text("Закрыть")}})
}
