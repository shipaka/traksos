package ru.traksos.minidiagnostic

import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

@Composable
internal fun MiniAuthBleDialog(onClose:()->Unit){
    val context=LocalContext.current
    var bindings by remember{mutableStateOf(runCatching{MiniAdapterKeyStore.listIds()}.getOrDefault(emptyList()))}
    var id by remember{mutableStateOf(bindings.singleOrNull().orEmpty())}
    var expanded by remember{mutableStateOf(false)}
    fun refreshBindings(){bindings=runCatching{MiniAdapterKeyStore.listIds()}.getOrDefault(emptyList())}
    var status by remember{mutableStateOf("Только ESP32 с USB, без автомобиля. Требуется ранее сохранённый индивидуальный ключ.")}
    var enrollment by remember{mutableStateOf<MiniBenchEnrollment?>(null)}
    var removeConfirm by remember{mutableStateOf(false)}
    var report by remember{mutableStateOf<MiniBenchCaptureReport?>(null)}
    var passiveMode by remember{mutableStateOf(false)}
    val legacyProbe=remember{MiniAuthBleProbe(context,onReport={report=it}){status=it}}
    val passiveProbe=remember{MiniAuthBleProbe(context,onReport={report=it},passiveBench=true){status=it}}
    val probe=if(passiveMode)passiveProbe else legacyProbe
    fun stopBoth(){legacyProbe.stop();passiveProbe.stop()}
    fun parsed():ByteArray?=id.takeIf{it.matches(Regex("[0-9A-Fa-f]{32}"))}?.chunked(2)?.map{it.toInt(16).toByte()}?.toByteArray()
    fun launch(){parsed()?.let{stopBoth();if(passiveMode)passiveProbe.start(it) else legacyProbe.start(it)}}
    val pickEnrollment=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        stopBoth();enrollment?.close();enrollment=null
        if(uri!=null){
            enrollment=runCatching{context.contentResolver.openInputStream(uri)?.use{MiniBenchEnrollment.read(it)}}.getOrNull()
            status=if(enrollment==null)"Неверный файл привязки" else "Проверьте ID и физический стенд перед сохранением"
        }
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){
        if(BenchBleProbe.permissions().all{p->context.checkSelfPermission(p)==android.content.pm.PackageManager.PERMISSION_GRANTED})launch()
        else status="Bluetooth недоступен без разрешения"
    }
    DisposableEffect(legacyProbe,passiveProbe){
        val lifecycle=(context as? ComponentActivity)?.lifecycle
        val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP){stopBoth();enrollment?.close();enrollment=null;removeConfirm=false;status="Проверка остановлена"}}
        lifecycle?.addObserver(observer)
        onDispose{lifecycle?.removeObserver(observer);stopBoth();enrollment?.close()}
    }
    enrollment?.let{e->
        AlertDialog(onDismissRequest={e.close();enrollment=null},title={Text("Подтвердить локальную привязку?")},
            text={Text("ID: "+e.idHex()+"\nПодтвердите, что файл получен от вашего физического USB-стенда. Существующий ключ не будет заменён.")},
            confirmButton={TextButton(onClick={
                val ok=runCatching{e.save()}.getOrDefault(false)
                if(ok){id=e.idHex();refreshBindings()}
                e.close();enrollment=null
                status=if(ok)"Ключ сохранён. Удалите исходный секретный файл после завершения настройки." else "Ключ не сохранён: привязка уже существует или ошибка Keystore"
            }){Text("Сохранить")}},dismissButton={TextButton(onClick={e.close();enrollment=null}){Text("Отмена")}})
    }
    if(removeConfirm)AlertDialog(onDismissRequest={removeConfirm=false},title={Text("Удалить локальную привязку?")},
        text={Text("Ключ на ESP32 не изменится. Для повторной привязки потребуется доверенный исходный файл.")},
        confirmButton={TextButton(onClick={
            probe.stop()
            val ok=parsed()?.let{runCatching{MiniAdapterKeyStore.remove(it)}.getOrDefault(false)}==true
            if(ok){refreshBindings();id=""}
            removeConfirm=false;status=if(ok)"Локальная привязка удалена" else "Ключ не найден или ошибка Keystore"
        }){Text("Удалить")}},dismissButton={TextButton(onClick={removeConfirm=false}){Text("Отмена")}})
    AlertDialog(onDismissRequest={stopBoth();enrollment?.close();onClose()},title={Text("Защищённый стенд ESP32")},text={
        Column(Modifier.heightIn(max=450.dp).verticalScroll(rememberScrollState())){
            Text(status)
            Text("Сохранённые адаптеры: "+bindings.size)
            TextButton(onClick={refreshBindings();expanded=true}){Text("Выбрать адаптер")}
            DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}){
                if(bindings.isEmpty())DropdownMenuItem(text={Text("Нет сохранённых привязок")},onClick={expanded=false})
                bindings.forEach{saved->
                    DropdownMenuItem(text={Text(saved)},onClick={stopBoth();id=saved;expanded=false;status="Адаптер выбран. Для проверки нажмите «Проверить»"})
                }
            }
            OutlinedTextField(id,{if(it.length<=32){stopBoth();id=it}},label={Text("ID адаптера (32 HEX)")},singleLine=true)
            TextButton(onClick={stopBoth();pickEnrollment.launch("application/octet-stream")}){Text("Импорт локальной привязки")}
            TextButton(enabled=parsed()!=null,onClick={stopBoth();removeConfirm=true}){Text("Удалить локальную привязку")}
            TextButton(onClick={stopBoth();passiveMode=!passiveMode;status="Режим стенда изменён"}){
                Text(if(passiveMode)"Режим: пассивная BLE-выгрузка (USB)" else "Режим: защищённый обмен CAN/K-line")
            }
            Text(if(passiveMode)"Прошивка esp32_passive_usb_bench. Отправьте A через USB serial перед подключением. Только синтетический K-line, без автомобиля."
                else "Проверяются авторизация, три контрольных обмена и синтетические окна CAN/K-line. Диагностика ЭБУ не запускается.")
            report?.let{result->
                Text("Стендовый отчёт — синтетические данные",style=MaterialTheme.typography.titleSmall)
                Text("Не является диагнозом автомобиля. В историю и журнал неизвестных ошибок не сохраняется.")
                result.sections.forEach{section->
                    Text(section.title,style=MaterialTheme.typography.titleSmall)
                    section.lines.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
                }
            }
        }
    },confirmButton={TextButton(enabled=parsed()!=null,onClick={
        if(BenchBleProbe.permissions().all{context.checkSelfPermission(it)==android.content.pm.PackageManager.PERMISSION_GRANTED})launch()
        else permission.launch(BenchBleProbe.permissions())
    }){Text("Проверить")}},dismissButton={TextButton(onClick={stopBoth();enrollment?.close();onClose()}){Text("Закрыть")}})
}
